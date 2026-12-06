import crypto from 'node:crypto';
import path from 'node:path';

export const PORT = Number(process.env.PORT || 3000);
export const DB_PATH = process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), 'data', 'bijliai.db');
export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

// Read JWT secret from environment or generate an ephemeral CSPRNG secret per process
export const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
export const JWT_EXPIRES_IN = '12h';

export const ODISHA_DISTRICTS = [
  { name: 'Khordha (Bhubaneswar)', lat: 20.2961, lng: 85.8245 },
  { name: 'Cuttack', lat: 20.4625, lng: 85.8830 },
  { name: 'Puri', lat: 19.8135, lng: 85.8312 },
  { name: 'Ganjam (Berhampur)', lat: 19.3149, lng: 84.7941 },
  { name: 'Sundargarh (Rourkela)', lat: 22.2604, lng: 84.8536 },
  { name: 'Sambalpur', lat: 21.4669, lng: 83.9812 },
  { name: 'Balasore', lat: 21.4934, lng: 86.9135 },
  { name: 'Koraput', lat: 18.8135, lng: 82.7123 },
] as const;

export const ODISHA_KNOWN_LOCALITIES = [
  { locality: 'Patia', district: 'Khordha (Bhubaneswar)', lat: 20.3533, lng: 85.8266 },
  { locality: 'Saheed Nagar', district: 'Khordha (Bhubaneswar)', lat: 20.2896, lng: 85.8442 },
  { locality: 'Rasulgarh', district: 'Khordha (Bhubaneswar)', lat: 20.2951, lng: 85.8624 },
  { locality: 'Jayadev Vihar', district: 'Khordha (Bhubaneswar)', lat: 20.2994, lng: 85.8211 },
  { locality: 'Chandrasekharpur', district: 'Khordha (Bhubaneswar)', lat: 20.3264, lng: 85.8178 },
  { locality: 'Khandagiri', district: 'Khordha (Bhubaneswar)', lat: 20.2569, lng: 85.7792 },
  { locality: 'Badambadi', district: 'Cuttack', lat: 20.4601, lng: 85.8819 },
  { locality: 'Buxi Bazaar', district: 'Cuttack', lat: 20.4658, lng: 85.8794 },
  { locality: 'CDA Sector 6', district: 'Cuttack', lat: 20.4712, lng: 85.8415 },
  { locality: 'Grand Road', district: 'Puri', lat: 19.8115, lng: 85.8295 },
  { locality: 'Gandhi Nagar', district: 'Ganjam (Berhampur)', lat: 19.3149, lng: 84.7941 },
  { locality: 'Chhend Colony', district: 'Sundargarh (Rourkela)', lat: 22.2489, lng: 84.8211 },
  { locality: 'Ainthapali', district: 'Sambalpur', lat: 21.4782, lng: 83.9912 },
] as const;

export const COMPLAINT_CATEGORIES = [
  'power_outage',
  'transformer_failure',
  'billing_issues',
  'faulty_meter',
  'voltage_fluctuation',
  'damaged_infrastructure',
  'other',
] as const;

export const COMPLAINT_STATUSES = [
  'submitted',
  'acknowledged',
  'assigned',
  'in_progress',
  'inspection_scheduled',
  'resolved',
  'closed',
] as const;

export const PRIORITY_LEVELS = ['critical', 'high', 'medium', 'low'] as const;

export const NOTICE_TYPES = ['planned', 'emergency', 'general', 'safety'] as const;
