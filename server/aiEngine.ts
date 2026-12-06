import { GoogleGenAI, Type } from '@google/genai';
import type { DatabaseSync } from 'node:sqlite';

export interface AIAnalysisResult {
  engineMode: 'gemini' | 'rule_based_fallback';
  modelName: string;
  detectedLanguage: 'en' | 'hi' | 'or' | 'mixed';
  predictedCategory: string;
  confidenceScore: number;
  priorityRecommendation: 'critical' | 'high' | 'medium' | 'low';
  priorityReason: string;
  summary: string;
  sentiment: 'urgent' | 'distressed' | 'frustrated' | 'neutral' | 'constructive';
  safetyFlags: string[];
  recommendedDepartment: string;
  recommendedAction: string;
  translatedText: string;
  embedding: number[];
  disclaimer: string;
}

export interface SimilarComplaintMatch {
  complaintId: number;
  complaintCode: string;
  title: string;
  locality: string;
  categorySlug: string;
  status: string;
  similarityScore: number;
}

const DEPARTMENT_BY_CATEGORY: Record<string, string> = {
  power_outage: 'Grid & Feeder Operations',
  transformer_failure: 'Transformer & Substation Maintenance',
  billing_issues: 'Billing & Revenue Services',
  faulty_meter: 'Metering & Voltage Quality',
  voltage_fluctuation: 'Metering & Voltage Quality',
  damaged_infrastructure: 'Grid & Feeder Operations',
  other: 'Grid & Feeder Operations',
};

export function detectLanguage(text: string): 'en' | 'hi' | 'or' | 'mixed' {
  const hasOdia = /[\u0B00-\u0B7F]/.test(text);
  const hasHindi = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[a-zA-Z]{3,}/.test(text);
  if (hasOdia) return 'or';
  if (hasHindi) return 'hi';
  if (hasLatin && (hasOdia || hasHindi)) return 'mixed';
  return 'en';
}

export function computeDeterministicEmbedding(text: string): number[] {
  const dims = 64;
  const vec = new Array<number>(dims).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (const tok of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      hash ^= tok.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vec[idx] += 1;
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (norm > 0) {
    for (let i = 0; i < dims; i++) {
      vec[i] = Number((vec[i] / norm).toFixed(4));
    }
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function runRuleBasedAnalysis(
  title: string,
  description: string,
  selectedCategory: string,
  locality: string,
  district: string
): AIAnalysisResult {
  const combined = `${title} ${description}`.toLowerCase();
  const lang = detectLanguage(`${title} ${description}`);

  const safetyFlags: string[] = [];
  if (/(spark|fire|smoke|blast|burn|burning|short circuit|arcing|ଆଗ|ଧୂଆଁ|चिंगारी|आग)/i.test(combined)) {
    safetyFlags.push('Potential fire or arcing hazard reported');
  }
  if (/(broken wire|fallen wire|hanging wire|snapped|live wire|shock|electrocution|ତାର ଛିଡ଼ି|तार टूटा|करंट)/i.test(combined)) {
    safetyFlags.push('Exposed or fallen conductor hazard reported');
  }
  if (/(hospital|clinic|ambulance|school|water supply|elderly|infant|medical)/i.test(combined)) {
    safetyFlags.push('Essential civic or medical dependency mentioned');
  }

  let predictedCategory = selectedCategory || 'other';
  if (/(transformer|dtr|substation|oil leak|ଟ୍ରାନ୍ସଫର୍ମର|ट्रांसफार्मर)/i.test(combined)) {
    predictedCategory = 'transformer_failure';
  } else if (/(pole|wire|cable|hanging|broken|tilted|conductor|ତାର|ଖୁଣ୍ଟ|खंभा|तार)/i.test(combined)) {
    predictedCategory = 'damaged_infrastructure';
  } else if (/(voltage|fluctuat|dim|high voltage|low voltage|surge|ଭୋଲଟେଜ|वोल्टेज)/i.test(combined)) {
    predictedCategory = 'voltage_fluctuation';
  } else if (/(bill|invoice|charge|overcharge|tariff|amount|arrears|ବିଲ୍|बिल)/i.test(combined)) {
    predictedCategory = 'billing_issues';
  } else if (/(meter|smart meter|blank|lcd|reading|ମିଟର|मीटर)/i.test(combined)) {
    predictedCategory = 'faulty_meter';
  } else if (/(outage|no power|no light|blackout|power cut|tripping|ବିଜୁଳି ନାହିଁ|बिजली नहीं)/i.test(combined)) {
    predictedCategory = 'power_outage';
  }

  let priorityRecommendation: 'critical' | 'high' | 'medium' | 'low' = 'medium';
  let priorityReason = 'Standard operational triage priority based on reported issue category.';

  if (safetyFlags.length > 0 || predictedCategory === 'damaged_infrastructure') {
    priorityRecommendation = 'critical';
    priorityReason = 'Safety hazard keywords (live/fallen conductor, sparking, or essential dependency) detected.';
  } else if (predictedCategory === 'transformer_failure' || predictedCategory === 'power_outage') {
    priorityRecommendation = 'high';
    priorityReason = 'Active supply disruption or transformer-level symptom affecting residential/commercial service.';
  } else if (predictedCategory === 'voltage_fluctuation' || predictedCategory === 'faulty_meter') {
    priorityRecommendation = 'medium';
    priorityReason = 'Quality-of-supply or metering concern requiring scheduled technical verification.';
  } else if (predictedCategory === 'billing_issues') {
    priorityRecommendation = 'low';
    priorityReason = 'Commercial billing review without immediate physical grid safety risk.';
  }

  let sentiment: AIAnalysisResult['sentiment'] = 'neutral';
  if (safetyFlags.length > 0 || /(urgent|emergency|danger|help|immediately|ଶୀଘ୍ର|तुरंत)/i.test(combined)) {
    sentiment = 'distressed';
  } else if (/(days|hours|tired|worst|repeated|harassed|frustrat)/i.test(combined)) {
    sentiment = 'frustrated';
  }

  const department = DEPARTMENT_BY_CATEGORY[predictedCategory] || 'Grid & Feeder Operations';
  const summary = `Rule-based triage summary (${locality}, ${district}): Consumer reported ${predictedCategory.replace(/_/g, ' ')} — "${title.trim()}".`;
  const recommendedAction =
    priorityRecommendation === 'critical'
      ? `Dispatch emergency safety inspection team to ${locality} before authorizing feeder re-energization.`
      : `Assign ticket to ${department} for field or ledger verification in ${locality}.`;

  return {
    engineMode: 'rule_based_fallback',
    modelName: 'bijliai-deterministic-fallback-v1',
    detectedLanguage: lang,
    predictedCategory,
    confidenceScore: 0.72,
    priorityRecommendation,
    priorityReason,
    summary,
    sentiment,
    safetyFlags,
    recommendedDepartment: department,
    recommendedAction,
    translatedText: description.trim(),
    embedding: computeDeterministicEmbedding(`${title} ${description} ${locality}`),
    disclaimer:
      'Rule-Based Fallback analysis (Gemini API key unavailable or skipped). Officer verification is required before confirming fault or closing grievance.',
  };
}

export async function analyzeComplaintWithAI(
  title: string,
  description: string,
  selectedCategory: string,
  locality: string,
  district: string
): Promise<AIAnalysisResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    return runRuleBasedAnalysis(title, description, selectedCategory, locality, district);
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `You are an electricity grievance triage assistant for Odisha utility operations.
Analyze the following consumer complaint (which may be in English, Hindi, or Odia).
Never claim hardware is broken as verified fact; use cautious triage phrasing ("reported symptom", "suggested inspection").

Title: ${title}
Description: ${description}
User-Selected Category: ${selectedCategory}
Locality: ${locality}, District: ${district}`;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedLanguage: { type: Type.STRING },
            predictedCategory: { type: Type.STRING },
            confidenceScore: { type: Type.NUMBER },
            priorityRecommendation: { type: Type.STRING },
            priorityReason: { type: Type.STRING },
            summary: { type: Type.STRING },
            sentiment: { type: Type.STRING },
            safetyFlags: { type: Type.ARRAY, items: { type: Type.STRING } },
            recommendedDepartment: { type: Type.STRING },
            recommendedAction: { type: Type.STRING },
            translatedText: { type: Type.STRING },
          },
          required: [
            'detectedLanguage',
            'predictedCategory',
            'confidenceScore',
            'priorityRecommendation',
            'priorityReason',
            'summary',
            'sentiment',
            'safetyFlags',
            'recommendedDepartment',
            'recommendedAction',
            'translatedText',
          ],
        },
      },
    });

    const raw = response.text ? JSON.parse(response.text) : null;
    if (!raw) {
      return runRuleBasedAnalysis(title, description, selectedCategory, locality, district);
    }

    const validPriorities = ['critical', 'high', 'medium', 'low'];
    const prio = validPriorities.includes(String(raw.priorityRecommendation).toLowerCase())
      ? (String(raw.priorityRecommendation).toLowerCase() as AIAnalysisResult['priorityRecommendation'])
      : 'medium';

    const validSentiments = ['urgent', 'distressed', 'frustrated', 'neutral', 'constructive'];
    const sent = validSentiments.includes(String(raw.sentiment).toLowerCase())
      ? (String(raw.sentiment).toLowerCase() as AIAnalysisResult['sentiment'])
      : 'neutral';

    const predCat = DEPARTMENT_BY_CATEGORY[String(raw.predictedCategory)] ? String(raw.predictedCategory) : selectedCategory;

    return {
      engineMode: 'gemini',
      modelName: 'gemini-3-flash-preview',
      detectedLanguage: (['en', 'hi', 'or', 'mixed'].includes(raw.detectedLanguage)
        ? raw.detectedLanguage
        : detectLanguage(`${title} ${description}`)) as AIAnalysisResult['detectedLanguage'],
      predictedCategory: predCat,
      confidenceScore: Math.min(0.99, Math.max(0.5, Number(raw.confidenceScore) || 0.86)),
      priorityRecommendation: prio,
      priorityReason: String(raw.priorityReason || 'AI triage priority assessment.'),
      summary: String(raw.summary || title),
      sentiment: sent,
      safetyFlags: Array.isArray(raw.safetyFlags) ? raw.safetyFlags.map(String) : [],
      recommendedDepartment: String(raw.recommendedDepartment || DEPARTMENT_BY_CATEGORY[predCat] || 'Grid & Feeder Operations'),
      recommendedAction: String(raw.recommendedAction || 'Assign to field officer for inspection.'),
      translatedText: String(raw.translatedText || description),
      embedding: computeDeterministicEmbedding(`${title} ${raw.translatedText || description} ${locality}`),
      disclaimer: 'AI-assisted triage via Gemini. Final fault verification and closure require authorized officer review.',
    };
  } catch {
    return runRuleBasedAnalysis(title, description, selectedCategory, locality, district);
  }
}

export function findSimilarAndClusterComplaints(
  db: DatabaseSync,
  complaintId: number
): SimilarComplaintMatch[] {
  const target = db
    .prepare(
      `SELECT c.id, c.complaint_code, c.title, c.description, c.locality, c.district, c.category_slug, c.is_demo,
              a.embedding_json
       FROM complaints c
       LEFT JOIN ai_analysis_records a ON a.complaint_id = c.id
       WHERE c.id = ?`
    )
    .get(complaintId) as
    | {
        id: number;
        complaint_code: string;
        title: string;
        description: string;
        locality: string;
        district: string;
        category_slug: string;
        is_demo: number;
        embedding_json: string | null;
      }
    | undefined;

  if (!target) return [];

  let targetEmb: number[] = [];
  try {
    targetEmb = target.embedding_json ? JSON.parse(target.embedding_json) : [];
  } catch {
    targetEmb = [];
  }
  if (!targetEmb.length) {
    targetEmb = computeDeterministicEmbedding(`${target.title} ${target.description} ${target.locality}`);
  }

  const candidates = db
    .prepare(
      `SELECT c.id, c.complaint_code, c.title, c.description, c.locality, c.district, c.category_slug, c.status,
              a.embedding_json
       FROM complaints c
       LEFT JOIN ai_analysis_records a ON a.complaint_id = c.id
       WHERE c.id != ? AND c.is_demo = ? AND c.district = ?`
    )
    .all(target.id, target.is_demo, target.district) as Array<{
    id: number;
    complaint_code: string;
    title: string;
    description: string;
    locality: string;
    district: string;
    category_slug: string;
    status: string;
    embedding_json: string | null;
  }>;

  const matches: SimilarComplaintMatch[] = [];
  for (const cand of candidates) {
    let candEmb: number[] = [];
    try {
      candEmb = cand.embedding_json ? JSON.parse(cand.embedding_json) : [];
    } catch {
      candEmb = [];
    }
    if (!candEmb.length) {
      candEmb = computeDeterministicEmbedding(`${cand.title} ${cand.description} ${cand.locality}`);
    }

    const vecSim = cosineSimilarity(targetEmb, candEmb);
    const sameLocality = cand.locality.trim().toLowerCase() === target.locality.trim().toLowerCase();
    const sameCategory = cand.category_slug === target.category_slug;
    const score = Math.min(
      0.99,
      Number((vecSim * 0.55 + (sameLocality ? 0.3 : 0) + (sameCategory ? 0.15 : 0)).toFixed(2))
    );

    if (score >= 0.45 || (sameLocality && sameCategory)) {
      matches.push({
        complaintId: cand.id,
        complaintCode: cand.complaint_code,
        title: cand.title,
        locality: cand.locality,
        categorySlug: cand.category_slug,
        status: cand.status,
        similarityScore: score,
      });
    }
  }

  matches.sort((a, b) => b.similarityScore - a.similarityScore);

  const localClusterMatches = matches.filter(
    (m) => m.locality.trim().toLowerCase() === target.locality.trim().toLowerCase() && m.similarityScore >= 0.5
  );

  if (localClusterMatches.length >= 1) {
    const existingGroup = db
      .prepare(
        `SELECT id, complaint_count FROM complaint_similarity_groups
         WHERE LOWER(locality) = LOWER(?) AND district = ? AND is_demo = ? AND status != 'resolved'
         ORDER BY id DESC LIMIT 1`
      )
      .get(target.locality, target.district, target.is_demo) as { id: number; complaint_count: number } | undefined;

    let clusterId = existingGroup?.id;
    if (!clusterId) {
      const codePrefix = target.district.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'OD');
      const countRow = db.prepare('SELECT COUNT(*) as cnt FROM complaint_similarity_groups').get() as { cnt: number };
      const clusterCode = `CLU-${codePrefix}-${String(countRow.cnt + 101).padStart(4, '0')}`;
      const avgScore = Number(
        (
          localClusterMatches.reduce((acc, item) => acc + item.similarityScore, 0) /
          localClusterMatches.length
        ).toFixed(2)
      );

      const res = db
        .prepare(
          `INSERT INTO complaint_similarity_groups (
            cluster_code, locality, district, primary_category,
            suspected_common_issue, recommended_investigation,
            avg_similarity_score, complaint_count, status, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
        )
        .run(
          clusterCode,
          target.locality,
          target.district,
          target.category_slug,
          `Multiple consumers in ${target.locality} reported related ${target.category_slug.replace(/_/g, ' ')} symptoms. Possible shared feeder or local transformer issue — physical inspection recommended before confirming root cause.`,
          `Inspect the serving feeder/DTR in ${target.locality} (${target.district}) and review grouped tickets before individual dispatch.`,
          avgScore,
          localClusterMatches.length + 1,
          target.is_demo
        );
      clusterId = Number(res.lastInsertRowid);
    }

    const upsertMember = db.prepare(
      `INSERT OR REPLACE INTO complaint_cluster_members (cluster_id, complaint_id, similarity_score)
       VALUES (?, ?, ?)`
    );
    upsertMember.run(clusterId, target.id, localClusterMatches[0].similarityScore);
    for (const m of localClusterMatches) {
      upsertMember.run(clusterId, m.complaintId, m.similarityScore);
    }

    const memberCountRow = db
      .prepare('SELECT COUNT(*) as cnt FROM complaint_cluster_members WHERE cluster_id = ?')
      .get(clusterId) as { cnt: number };

    db.prepare(
      `UPDATE complaint_similarity_groups
       SET complaint_count = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(memberCountRow.cnt, clusterId);
  }

  return matches.slice(0, 6);
}
