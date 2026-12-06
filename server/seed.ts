import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';
import { computeDeterministicEmbedding } from './aiEngine.ts';

function toIsoOffsetHours(offsetHours: number): string {
  return new Date(Date.now() + offsetHours * 3600 * 1000).toISOString();
}

export function seedDemoNoticesIfEmpty(
  db: DatabaseSync,
  explicitAdminId?: number,
  explicitOfficerId?: number
): void {
  const existingNotices = db.prepare('SELECT COUNT(*) as cnt FROM notices').get() as { cnt: number };
  if (existingNotices.cnt > 0) {
    return;
  }

  let adminId = explicitAdminId;
  let officerId = explicitOfficerId;

  if (!adminId) {
    const adm = db.prepare(`SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`).get() as
      | { id: number }
      | undefined;
    adminId = adm?.id;
  }
  if (!officerId) {
    const off = db.prepare(`SELECT id FROM users WHERE role = 'officer' ORDER BY id ASC LIMIT 1`).get() as
      | { id: number }
      | undefined;
    officerId = off?.id ?? adminId;
  }

  const insertNotice = db.prepare(
    `INSERT INTO notices (
      title, body, notice_type, locality, district, latitude, longitude,
      starts_at, ends_at, affected_consumers, helpline, is_active, is_demo, posted_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
  );

  // 1. Ongoing Emergency Outage (Patia, Bhubaneswar — active NOW for Countdown + Live badge)
  insertNotice.run(
    'Patia 11kV Feeder Transformer Repair & Supply Suspension',
    'Emergency transformer oil filtration and HT jumper replacement is underway near KIIT Square, Patia. Power supply is isolated for line crew safety; phased restoration begins from Chandrasekharpur side.',
    'emergency',
    'Patia',
    'Khordha (Bhubaneswar)',
    20.3533,
    85.8266,
    toIsoOffsetHours(-0.8),
    toIsoOffsetHours(2.6),
    4500,
    '1912',
    officerId ?? null
  );

  // 2. Planned Maintenance Later Today (Buxi Bazaar, Cuttack)
  insertNotice.run(
    'Buxi Bazaar 11kV Line & Insulator Preventive Maintenance',
    'Scheduled conductor tensioning and pin insulator replacement along Buxi Bazaar Main Road feeder. Essential hospital lines remain on alternate ring feed.',
    'planned',
    'Buxi Bazaar',
    'Cuttack',
    20.4658,
    85.8794,
    toIsoOffsetHours(3.0),
    toIsoOffsetHours(6.0),
    2200,
    '1912',
    officerId ?? null
  );

  // 3. Active Safety Alert Banner (Rasulgarh, Bhubaneswar)
  insertNotice.run(
    'Damaged overhead wire reported near Rasulgarh Industrial Chowk',
    'Stay at least 15 meters away from the sagging LT wire near Rasulgarh Industrial Service Lane. Section has been isolated and line patrol crew is securing the span. Report hazards immediately on 1912.',
    'safety',
    'Rasulgarh',
    'Khordha (Bhubaneswar)',
    20.2951,
    85.8624,
    toIsoOffsetHours(-0.5),
    toIsoOffsetHours(8.0),
    null,
    '1912',
    adminId ?? null
  );

  // 4. General Camp Announcement (Today — Ainthapali, Sambalpur)
  insertNotice.run(
    'New Connection & Smart Meter Facilitation Camp — Sambalpur',
    'Single-window help desk for new domestic electricity connections, load enhancement applications, and smart meter queries at Ainthapali Division Office.',
    'general',
    'Ainthapali',
    'Sambalpur',
    21.4782,
    83.9912,
    toIsoOffsetHours(1.0),
    toIsoOffsetHours(9.0),
    null,
    '1912',
    adminId ?? null
  );

  // 5. Upcoming Planned Load Shedding (Tomorrow — Grand Road, Puri)
  insertNotice.run(
    'Puri Town Substation Morning Load Balancing & Feeder Check',
    'Morning preventive maintenance at Puri Grand Road 33/11kV substation ahead of weekend peak demand. Restoration expected within 3 hours.',
    'planned',
    'Grand Road',
    'Puri',
    19.8115,
    85.8295,
    toIsoOffsetHours(22.0),
    toIsoOffsetHours(25.0),
    3100,
    '1912',
    officerId ?? null
  );

  // 6. Upcoming General Announcement (Billing & Meter Schedule — Saheed Nagar)
  insertNotice.run(
    'Billing Rebate Deadline & Smart Meter Reading Schedule — Saheed Nagar',
    'Prompt digital payment rebate closes on the 15th of the month. Door-to-door smart meter verification drive across Saheed Nagar Blocks A–D from 10 AM to 4 PM.',
    'general',
    'Saheed Nagar',
    'Khordha (Bhubaneswar)',
    20.2896,
    85.8442,
    toIsoOffsetHours(30.0),
    toIsoOffsetHours(38.0),
    null,
    '1912',
    adminId ?? null
  );

  // 7. Past Completed Notice (Chhend Colony, Rourkela)
  insertNotice.run(
    'Chhend Phase-II Pole Replacement & Tree Trimming Completed',
    'Preventive branch clearance and tilted pole straightening near Chhend Market completed and feeder re-energized normally.',
    'planned',
    'Chhend Colony',
    'Sundargarh (Rourkela)',
    22.2489,
    84.8211,
    toIsoOffsetHours(-48.0),
    toIsoOffsetHours(-44.0),
    1600,
    '1912',
    officerId ?? null
  );

  // Seed 4 recent demo outage votes in Patia (so 1 more "No Power" vote crosses the 5-report community cluster threshold)
  const existingVotes = db.prepare('SELECT COUNT(*) as cnt FROM outage_reports').get() as { cnt: number };
  if (existingVotes.cnt === 0) {
    const insertVote = db.prepare(
      `INSERT INTO outage_reports (locality, district, has_power, reported_at)
       VALUES (?, ?, ?, datetime('now', ?))`
    );
    insertVote.run('Patia', 'Khordha (Bhubaneswar)', 0, '-18 minutes');
    insertVote.run('Patia', 'Khordha (Bhubaneswar)', 0, '-12 minutes');
    insertVote.run('Patia', 'Khordha (Bhubaneswar)', 0, '-8 minutes');
    insertVote.run('Patia', 'Khordha (Bhubaneswar)', 0, '-4 minutes');
    insertVote.run('Saheed Nagar', 'Khordha (Bhubaneswar)', 0, '-14 minutes');
    insertVote.run('Saheed Nagar', 'Khordha (Bhubaneswar)', 1, '-6 minutes');
  }
}

export function seedDatabase(db: DatabaseSync): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0) {
    seedDemoNoticesIfEmpty(db);
    return;
  }

  // 1. Seed Departments
  const insertDept = db.prepare(
    `INSERT INTO departments (name, code, zone, description, contact_email)
     VALUES (?, ?, ?, ?, ?)`
  );
  const gfoId = Number(
    insertDept.run(
      'Grid & Feeder Operations',
      'GFO',
      'Central & Coastal Odisha',
      'Manages 33kV/11kV feeder outages, overhead line faults, and storm restoration.',
      'gfo-ops@bijliai.demo'
    ).lastInsertRowid
  );
  const tsmId = Number(
    insertDept.run(
      'Transformer & Substation Maintenance',
      'TSM',
      'Odisha Distribution Circle',
      'Handles distribution transformer (DTR) inspection, oil testing, and substation equipment.',
      'tsm-maint@bijliai.demo'
    ).lastInsertRowid
  );
  const brsId = Number(
    insertDept.run(
      'Billing & Revenue Services',
      'BRS',
      'Consumer Billing Cell',
      'Resolves tariff disputes, abnormal bill spikes, arrears reconciliation, and consumer ledger updates.',
      'billing-cell@bijliai.demo'
    ).lastInsertRowid
  );
  const mvqId = Number(
    insertDept.run(
      'Metering & Voltage Quality',
      'MVQ',
      'Smart Metering Division',
      'Addresses smart/static meter faults, phase imbalance, and low/high voltage fluctuations.',
      'metering-qa@bijliai.demo'
    ).lastInsertRowid
  );

  // 2. Seed Categories
  const insertCat = db.prepare(
    `INSERT INTO categories (slug, name, description, default_department_id, sla_hours)
     VALUES (?, ?, ?, ?, ?)`
  );
  insertCat.run('power_outage', 'Power Outage', 'Unscheduled supply interruption or area blackout.', gfoId, 6);
  insertCat.run('transformer_failure', 'Transformer Failure', 'DTR sparking, overheating, fuse blowouts, or suspected failure.', tsmId, 8);
  insertCat.run('billing_issues', 'Electricity Billing Issues', 'Abnormal bill amount, incorrect reading, or duplicate charges.', brsId, 48);
  insertCat.run('faulty_meter', 'Faulty Electricity Meter', 'Blank LCD, burnt terminal, or non-recording meter.', mvqId, 24);
  insertCat.run('voltage_fluctuation', 'Voltage Fluctuation', 'Persistent low/high voltage or rapid dimming affecting appliances.', mvqId, 12);
  insertCat.run('damaged_infrastructure', 'Damaged Electrical Infrastructure', 'Tilted pole, sagging conductor, exposed junction box, or snapped wire.', gfoId, 4);
  insertCat.run('other', 'Other Electricity Complaints', 'Service connection, pole shifting, or general electricity queries.', gfoId, 36);

  // 3. Seed Demo Users (clearly flagged is_demo = 1)
  const insertUser = db.prepare(
    `INSERT INTO users (full_name, email, phone, password_hash, role, is_active, is_demo)
     VALUES (?, ?, ?, ?, ?, 1, 1)`
  );

  const consumer1Id = Number(
    insertUser.run('Ananya Mohanty', 'consumer@bijliai.demo', '9437011223', hashPassword('Demo@1234'), 'consumer').lastInsertRowid
  );
  const consumer2Id = Number(
    insertUser.run('Subrat Pattnaik', 'subrat@bijliai.demo', '9437099881', hashPassword('Demo@1234'), 'consumer').lastInsertRowid
  );
  const consumer3Id = Number(
    insertUser.run('Priyanka Das', 'priyanka@bijliai.demo', '9861044552', hashPassword('Demo@1234'), 'consumer').lastInsertRowid
  );
  const consumer4Id = Number(
    insertUser.run('Manoj Kumar Behera', 'manoj@bijliai.demo', '9937255110', hashPassword('Demo@1234'), 'consumer').lastInsertRowid
  );

  const officer1Id = Number(
    insertUser.run('Er. Rajesh Mishra', 'officer@bijliai.demo', '9437100200', hashPassword('Officer@1234'), 'officer').lastInsertRowid
  );
  const officer2Id = Number(
    insertUser.run('Er. Smruti Rout', 'smruti.officer@bijliai.demo', '9437100300', hashPassword('Officer@1234'), 'officer').lastInsertRowid
  );
  const adminId = Number(
    insertUser.run('Biswajit Nayak', 'admin@bijliai.demo', '9437100999', hashPassword('Admin@1234'), 'admin').lastInsertRowid
  );

  const insertConsumerProfile = db.prepare(
    `INSERT INTO consumer_profiles (user_id, consumer_number, meter_number, district, locality, address, feeder_name)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertConsumerProfile.run(consumer1Id, 'OD-BHU-104829', 'SM-992104', 'Khordha (Bhubaneswar)', 'Saheed Nagar', 'Plot 42, Janpath Lane, Saheed Nagar', 'Saheed Nagar 11kV Feeder-B');
  insertConsumerProfile.run(consumer2Id, 'OD-BHU-209311', 'SM-883412', 'Khordha (Bhubaneswar)', 'Patia', 'Flat 3B, KIIT Road, Patia', 'Patia 11kV Urban Feeder');
  insertConsumerProfile.run(consumer3Id, 'OD-CTC-330192', 'EM-442190', 'Cuttack', 'Badambadi', 'Near Link Road, Badambadi', 'Badambadi Central Feeder');
  insertConsumerProfile.run(consumer4Id, 'OD-BHU-118204', 'SM-994012', 'Khordha (Bhubaneswar)', 'Saheed Nagar', 'Block C-14, Rupali Square, Saheed Nagar', 'Saheed Nagar 11kV Feeder-B');

  const insertOfficerProfile = db.prepare(
    `INSERT INTO officer_profiles (user_id, employee_code, designation, department_id, assigned_district, assigned_localities, is_available)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  );
  insertOfficerProfile.run(officer1Id, 'EMP-OD-401', 'Junior Engineer (Electrical)', tsmId, 'Khordha (Bhubaneswar)', 'Saheed Nagar, Patia, Khandagiri, Jayadev Vihar');
  insertOfficerProfile.run(officer2Id, 'EMP-OD-512', 'Sub-Divisional Officer (Commerce & Metering)', mvqId, 'Cuttack', 'Badambadi, CDA Sector 6, Puri Town, Berhampur');

  const demoComplaints = [
    {
      code: 'BJL-2026-0101',
      consumerId: consumer1Id,
      category: 'transformer_failure',
      title: 'Repeated sparking near Saheed Nagar Block-B transformer',
      description: 'Since 6 AM today, loud sparking sound and smoke smell observed near the 250kVA pole-mounted transformer beside Rupali Square. Power keeps tripping every 10 minutes for the entire lane.',
      lang: 'en',
      translated: 'Since 6 AM today, loud sparking sound and smoke smell observed near the 250kVA pole-mounted transformer beside Rupali Square. Power keeps tripping every 10 minutes for the entire lane.',
      district: 'Khordha (Bhubaneswar)',
      locality: 'Saheed Nagar',
      landmark: 'Near Rupali Square Market',
      lat: 20.2896,
      lng: 85.8442,
      consumerNo: 'OD-BHU-104829',
      status: 'inspection_scheduled',
      priority: 'critical',
      dept: 'Transformer & Substation Maintenance',
      sentiment: 'distressed',
      safetyFlags: ['Potential fire or arcing hazard reported'],
      summary: 'Repeated sparking and intermittent tripping reported near Rupali Square distribution transformer in Saheed Nagar.',
      action: 'Dispatch safety crew immediately to isolate and visually inspect the Saheed Nagar Block-B transformer.',
      assignedTo: officer1Id,
      assignedDept: tsmId,
      daysAgo: 1,
    },
    {
      code: 'BJL-2026-0102',
      consumerId: consumer4Id,
      category: 'voltage_fluctuation',
      title: 'Severe voltage drop and dimming lights in Saheed Nagar Lane 4',
      description: 'Lights are flickering and voltage drops below 150V whenever AC or water motor starts. Neighbours near Rupali Square are facing the exact same fluctuation since morning.',
      lang: 'en',
      translated: 'Lights are flickering and voltage drops below 150V whenever AC or water motor starts. Neighbours near Rupali Square are facing the exact same fluctuation since morning.',
      district: 'Khordha (Bhubaneswar)',
      locality: 'Saheed Nagar',
      landmark: 'Lane 4 behind BMH',
      lat: 20.2912,
      lng: 85.8458,
      consumerNo: 'OD-BHU-118204',
      status: 'assigned',
      priority: 'high',
      dept: 'Metering & Voltage Quality',
      sentiment: 'urgent',
      safetyFlags: [],
      summary: 'Severe voltage drop under 150V reported by multiple households in Saheed Nagar Lane 4.',
      action: 'Verify phase load balancing and neutral continuity at the Saheed Nagar 11kV Feeder-B transformer.',
      assignedTo: officer1Id,
      assignedDept: tsmId,
      daysAgo: 1,
    },
    {
      code: 'BJL-2026-0103',
      consumerId: consumer1Id,
      category: 'voltage_fluctuation',
      title: 'ସହିଦ ନଗରରେ ଅତ୍ୟଧିକ ଭୋଲଟେଜ୍ ଅସ୍ଥିରତା (Voltage instability in Saheed Nagar)',
      description: 'ସକାଳୁ ଆମ ଅଞ୍ଚଳରେ ବିଜୁଳି ଭୋଲଟେଜ୍ ବହୁତ କମିଯାଉଛି ଓ ଫ୍ରିଜ୍ ବନ୍ଦ ହୋଇଯାଉଛି। ଦୟାକରି ଶୀଘ୍ର ଯାଞ୍ଚ କରନ୍ତୁ।',
      lang: 'or',
      translated: 'Since morning, electricity voltage in our Saheed Nagar area has been dropping severely and refrigerators are shutting down. Please inspect urgently.',
      district: 'Khordha (Bhubaneswar)',
      locality: 'Saheed Nagar',
      landmark: 'Janpath Side Road',
      lat: 20.2881,
      lng: 85.8427,
      consumerNo: 'OD-BHU-104829',
      status: 'acknowledged',
      priority: 'high',
      dept: 'Metering & Voltage Quality',
      sentiment: 'urgent',
      safetyFlags: [],
      summary: 'Odia grievance reporting severe morning voltage drops affecting household appliances in Saheed Nagar.',
      action: 'Cross-check with concurrent Saheed Nagar voltage complaints and inspect feeder tap settings.',
      assignedTo: officer1Id,
      assignedDept: tsmId,
      daysAgo: 1,
    },
    {
      code: 'BJL-2026-0104',
      consumerId: consumer2Id,
      category: 'power_outage',
      title: 'No electricity supply for 5 hours in Patia KIIT Square',
      description: 'Entire apartment complex and adjacent lane near KIIT Square has been without power since 11:30 AM. Elderly residents and water pump operations are affected.',
      lang: 'en',
      translated: 'Entire apartment complex and adjacent lane near KIIT Square has been without power since 11:30 AM. Elderly residents and water pump operations are affected.',
      district: 'Khordha (Bhubaneswar)',
      locality: 'Patia',
      landmark: 'Near KIIT Square',
      lat: 20.3533,
      lng: 85.8266,
      consumerNo: 'OD-BHU-209311',
      status: 'in_progress',
      priority: 'high',
      dept: 'Grid & Feeder Operations',
      sentiment: 'urgent',
      safetyFlags: ['Essential civic or medical dependency mentioned'],
      summary: '5-hour feeder outage impacting residential complex and water pumping in Patia KIIT Square.',
      action: 'Check Patia 11kV Urban Feeder breaker status and dispatch line patrol team.',
      assignedTo: officer1Id,
      assignedDept: gfoId,
      daysAgo: 2,
    },
    {
      code: 'BJL-2026-0105',
      consumerId: consumer3Id,
      category: 'billing_issues',
      title: 'Abnormal electricity bill jump of ₹14,800 in Badambadi',
      description: 'My regular monthly bill is around ₹1,400 for 220 units, but this cycle shows ₹14,800 with an estimated reading of 1,980 units despite normal usage.',
      lang: 'en',
      translated: 'My regular monthly bill is around ₹1,400 for 220 units, but this cycle shows ₹14,800 with an estimated reading of 1,980 units despite normal usage.',
      district: 'Cuttack',
      locality: 'Badambadi',
      landmark: 'Link Road Cross',
      lat: 20.4601,
      lng: 85.8819,
      consumerNo: 'OD-CTC-330192',
      status: 'resolved',
      priority: 'medium',
      dept: 'Billing & Revenue Services',
      sentiment: 'frustrated',
      safetyFlags: [],
      summary: 'Ten-fold billing anomaly (₹14,800 vs ₹1,400 average) due to suspected estimated meter reading.',
      action: 'Verify actual meter photograph against billing ledger and issue revised invoice if discrepancy confirmed.',
      assignedTo: officer2Id,
      assignedDept: brsId,
      daysAgo: 5,
    },
    {
      code: 'BJL-2026-0106',
      consumerId: consumer3Id,
      category: 'damaged_infrastructure',
      title: 'बादामबाड़ी में झुका हुआ बिजली का खंभा और लटकता तार',
      description: 'कल रात की तेज हवा के बाद बस स्टैंड के पास एक बिजली का खंभा झुक गया है और तार सड़क के बहुत नीचे लटक रहे हैं। दुर्घटना का खतरा है।',
      lang: 'hi',
      translated: 'After last night strong winds, an electricity pole near Badambadi bus stand has tilted and wires are hanging very low over the road. Risk of accident.',
      district: 'Cuttack',
      locality: 'Badambadi',
      landmark: 'Near Bus Stand Gate 2',
      lat: 20.4648,
      lng: 85.8842,
      consumerNo: 'OD-CTC-330192',
      status: 'assigned',
      priority: 'critical',
      dept: 'Grid & Feeder Operations',
      sentiment: 'distressed',
      safetyFlags: ['Exposed or fallen conductor hazard reported'],
      summary: 'Hindi complaint reporting a wind-tilted pole and dangerously low-hanging overhead wires near Badambadi Bus Stand.',
      action: 'Urgently barricade zone, de-energize feeder section if needed, and straighten pole/re-tension conductor.',
      assignedTo: officer2Id,
      assignedDept: gfoId,
      daysAgo: 1,
    },
    {
      code: 'BJL-2026-0107',
      consumerId: consumer2Id,
      category: 'faulty_meter',
      title: 'Smart meter LCD display completely blank after rain',
      description: 'The digital smart meter outside our gate has no display since yesterday evening rainfall, though indoor power supply is working.',
      lang: 'en',
      translated: 'The digital smart meter outside our gate has no display since yesterday evening rainfall, though indoor power supply is working.',
      district: 'Khordha (Bhubaneswar)',
      locality: 'Khandagiri',
      landmark: 'Dharma Vihar Lane 2',
      lat: 20.2569,
      lng: 85.7792,
      consumerNo: 'OD-BHU-209311',
      status: 'submitted',
      priority: 'medium',
      dept: 'Metering & Voltage Quality',
      sentiment: 'constructive',
      safetyFlags: [],
      summary: 'Blank smart meter LCD display following rain exposure in Khandagiri.',
      action: 'Inspect meter terminal seal and moisture ingress; schedule replacement if display unit failed.',
      assignedTo: null,
      assignedDept: mvqId,
      daysAgo: 0,
    },
    {
      code: 'BJL-2026-0108',
      consumerId: consumer3Id,
      category: 'power_outage',
      title: 'Frequent evening tripping in CDA Sector 6',
      description: 'Power trips 4-5 times every evening between 7 PM and 10 PM in CDA Sector 6 Cuttack.',
      lang: 'en',
      translated: 'Power trips 4-5 times every evening between 7 PM and 10 PM in CDA Sector 6 Cuttack.',
      district: 'Cuttack',
      locality: 'CDA Sector 6',
      landmark: 'Near Markat Nagar Park',
      lat: 20.4712,
      lng: 85.8415,
      consumerNo: 'OD-CTC-330192',
      status: 'resolved',
      priority: 'medium',
      dept: 'Grid & Feeder Operations',
      sentiment: 'frustrated',
      safetyFlags: [],
      summary: 'Recurring peak-hour evening power tripping reported in CDA Sector 6, Cuttack.',
      action: 'Check evening peak feeder load logs and inspect jumper connections.',
      assignedTo: officer2Id,
      assignedDept: gfoId,
      daysAgo: 6,
    },
    {
      code: 'BJL-2026-0109',
      consumerId: consumer4Id,
      category: 'power_outage',
      title: 'Phase failure in Grand Road residential lane, Puri',
      description: 'Single phase out since afternoon in our street near Grand Road while opposite buildings have normal supply.',
      lang: 'en',
      translated: 'Single phase out since afternoon in our street near Grand Road while opposite buildings have normal supply.',
      district: 'Puri',
      locality: 'Grand Road',
      landmark: 'Badasankha Chowk',
      lat: 19.8115,
      lng: 85.8295,
      consumerNo: 'OD-BHU-118204',
      status: 'submitted',
      priority: 'medium',
      dept: 'Grid & Feeder Operations',
      sentiment: 'neutral',
      safetyFlags: [],
      summary: 'Localized single-phase supply failure near Badasankha Chowk, Puri.',
      action: 'Inspect pole-top fuse and LT service line junction.',
      assignedTo: null,
      assignedDept: gfoId,
      daysAgo: 0,
    },
    {
      code: 'BJL-2026-0110',
      consumerId: consumer2Id,
      category: 'voltage_fluctuation',
      title: 'High voltage surge tripping stabilizers in Berhampur',
      description: 'Voltage exceeded 265V briefly around midnight and tripped residential stabilizers in Gandhi Nagar.',
      lang: 'en',
      translated: 'Voltage exceeded 265V briefly around midnight and tripped residential stabilizers in Gandhi Nagar.',
      district: 'Ganjam (Berhampur)',
      locality: 'Gandhi Nagar',
      landmark: 'Main Road 3rd Lane',
      lat: 19.3149,
      lng: 84.7941,
      consumerNo: 'OD-BHU-209311',
      status: 'acknowledged',
      priority: 'high',
      dept: 'Metering & Voltage Quality',
      sentiment: 'urgent',
      safetyFlags: [],
      summary: 'Over-voltage surge (>265V) tripping residential protection gear in Gandhi Nagar, Berhampur.',
      action: 'Inspect neutral earthing at local distribution transformer to rule out floating neutral.',
      assignedTo: officer2Id,
      assignedDept: mvqId,
      daysAgo: 3,
    },
    {
      code: 'BJL-2026-0111',
      consumerId: consumer1Id,
      category: 'billing_issues',
      title: 'Duplicate security deposit charge on Rourkela account',
      description: 'Paid security deposit adjustment last month with receipt, yet current bill includes the same charge again.',
      lang: 'en',
      translated: 'Paid security deposit adjustment last month with receipt, yet current bill includes the same charge again.',
      district: 'Sundargarh (Rourkela)',
      locality: 'Chhend Colony',
      landmark: 'Phase 2 Market',
      lat: 22.2489,
      lng: 84.8211,
      consumerNo: 'OD-BHU-104829',
      status: 'resolved',
      priority: 'low',
      dept: 'Billing & Revenue Services',
      sentiment: 'constructive',
      safetyFlags: [],
      summary: 'Duplicate security deposit line item appearing on monthly electricity bill despite prior payment.',
      action: 'Reconcile payment receipt reference in billing ledger and issue credit adjustment.',
      assignedTo: officer2Id,
      assignedDept: brsId,
      daysAgo: 7,
    },
    {
      code: 'BJL-2026-0112',
      consumerId: consumer4Id,
      category: 'transformer_failure',
      title: 'Oil seepage noticed at Saheed Nagar Feeder-B plinth',
      description: 'Dark oil marks spreading on the concrete plinth below the transformer near Saheed Nagar park.',
      lang: 'en',
      translated: 'Dark oil marks spreading on the concrete plinth below the transformer near Saheed Nagar park.',
      district: 'Khordha (Bhubaneswar)',
      locality: 'Saheed Nagar',
      landmark: 'Saheed Nagar Park Corner',
      lat: 20.2904,
      lng: 85.8451,
      consumerNo: 'OD-BHU-118204',
      status: 'assigned',
      priority: 'high',
      dept: 'Transformer & Substation Maintenance',
      sentiment: 'constructive',
      safetyFlags: ['Potential fire or arcing hazard reported'],
      summary: 'Transformer gasket oil seepage observed near Saheed Nagar Park Corner.',
      action: 'Inspect oil level gauge, silica gel breather, and bushing seals during scheduled DTR check.',
      assignedTo: officer1Id,
      assignedDept: tsmId,
      daysAgo: 1,
    },
  ];

  const insertComplaint = db.prepare(
    `INSERT INTO complaints (
      complaint_code, consumer_id, category_slug, title, description,
      original_language, translated_description, district, locality, landmark,
      latitude, longitude, consumer_number, status, priority, sla_due_at, sla_breached, is_demo, created_at, updated_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), ?, 1, datetime('now', ?), datetime('now', ?), ?)`
  );

  const insertAI = db.prepare(
    `INSERT INTO ai_analysis_records (
      complaint_id, engine_mode, model_name, detected_language, predicted_category,
      confidence_score, priority_recommendation, priority_reason, summary, sentiment,
      safety_flags_json, recommended_department, recommended_action, embedding_json, disclaimer
    ) VALUES (?, 'rule_based_fallback', 'bijliai-demo-seed-v1', ?, ?, 0.89, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const insertHistory = db.prepare(
    `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, notes, field_inspection_notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now', ?))`
  );

  const insertAssign = db.prepare(
    `INSERT INTO complaint_assignments (complaint_id, officer_id, department_id, assigned_by, notes, is_active)
     VALUES (?, ?, ?, ?, ?, 1)`
  );

  const complaintIds: number[] = [];

  for (let idx = 0; idx < demoComplaints.length; idx++) {
    const item = demoComplaints[idx];
    const offset = `-${item.daysAgo} days`;
    const slaOffset = idx === 3 ? '-2 hours' : '+18 hours';
    const isBreached = idx === 3 ? 1 : 0;
    const resolvedAt = item.status === 'resolved' ? new Date(Date.now() - item.daysAgo * 43200000).toISOString() : null;
    const cId = Number(
      insertComplaint.run(
        item.code,
        item.consumerId,
        item.category,
        item.title,
        item.description,
        item.lang,
        item.translated,
        item.district,
        item.locality,
        item.landmark,
        item.lat,
        item.lng,
        item.consumerNo,
        item.status,
        item.priority,
        slaOffset,
        isBreached,
        offset,
        offset,
        resolvedAt
      ).lastInsertRowid
    );
    complaintIds.push(cId);

    const emb = computeDeterministicEmbedding(`${item.title} ${item.description} ${item.locality}`);
    insertAI.run(
      cId,
      item.lang,
      item.category,
      item.priority,
      `Triage assessed priority as ${item.priority} based on locality and symptom indicators.`,
      item.summary,
      item.sentiment,
      JSON.stringify(item.safetyFlags),
      item.dept,
      item.action,
      JSON.stringify(emb),
      'Demonstration seed triage record. Final fault verification and closure require authorized officer inspection.'
    );

    insertHistory.run(cId, null, 'submitted', item.consumerId, 'Complaint submitted via Consumer Portal (Demo Data).', null, offset);

    if (item.assignedTo) {
      insertAssign.run(cId, item.assignedTo, item.assignedDept, adminId, 'Routed by zone triage rules.');
    }

    if (item.status !== 'submitted') {
      insertHistory.run(
        cId,
        'submitted',
        item.status,
        item.assignedTo || adminId,
        item.status === 'resolved'
          ? 'Field team verified and resolved the reported issue.'
          : `Status updated to ${item.status.replace('_', ' ')} for field action.`,
        item.status === 'resolved' ? 'On-site inspection completed; parameters verified nominal.' : null,
        offset
      );
    }
  }

  const clusterId = Number(
    db
      .prepare(
        `INSERT INTO complaint_similarity_groups
         (cluster_code, locality, district, primary_category, suspected_common_issue, recommended_investigation, avg_similarity_score, complaint_count, status, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'under_inspection', 1)`
      )
      .run(
        'CLU-KHO-0101',
        'Saheed Nagar',
        'Khordha (Bhubaneswar)',
        'transformer_failure',
        '4 consumers within 400m in Saheed Nagar reported sparking, oil seepage, and severe voltage drops on Feeder-B. Possible shared DTR bushing or neutral issue — requires physical inspection to verify.',
        'Inspect 250kVA Saheed Nagar Block-B DTR (Rupali Square) neutral earth resistance, LT fuse clips, and oil level before confirming fault root cause.',
        0.84,
        4
      ).lastInsertRowid
  );

  const insertClusterMember = db.prepare(
    `INSERT INTO complaint_cluster_members (cluster_id, complaint_id, similarity_score) VALUES (?, ?, ?)`
  );
  insertClusterMember.run(clusterId, complaintIds[0], 0.94);
  insertClusterMember.run(clusterId, complaintIds[1], 0.85);
  insertClusterMember.run(clusterId, complaintIds[2], 0.81);
  insertClusterMember.run(clusterId, complaintIds[11], 0.78);

  const insertNotif = db.prepare(
    `INSERT INTO notifications (user_id, complaint_id, title, message, type, is_read)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertNotif.run(
    consumer1Id,
    complaintIds[0],
    'Inspection Scheduled — BJL-2026-0101',
    'Er. Rajesh Mishra has scheduled a field safety inspection for your Saheed Nagar complaint.',
    'status_update',
    0
  );
  insertNotif.run(
    consumer3Id,
    complaintIds[4],
    'Complaint Resolved — BJL-2026-0105',
    'Your Badambadi billing dispute has been resolved after meter verification.',
    'resolution',
    0
  );

  db.prepare(
    `INSERT INTO feedback (complaint_id, consumer_id, rating, comments, resolved_satisfactorily)
     VALUES (?, ?, 5, 'Billing ledger was corrected within 24 hours after sharing meter reading photo.', 1)`
  ).run(complaintIds[4], consumer3Id);

  db.prepare(
    `INSERT INTO activity_logs (actor_id, actor_role, action, entity_type, entity_id, details)
     VALUES (?, 'admin', 'SEED_DEMO_DATA', 'system', 'initial', 'Initialized BijliAI demonstration dataset for Odisha localities.')`
  ).run(adminId);

  seedDemoNoticesIfEmpty(db, adminId, officer1Id);
}
