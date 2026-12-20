import type { Language } from '../types';

export interface LanguageMeta {
  code: Language;
  nativeLabel: string;
  isoBadge: string;
  dir: 'ltr' | 'rtl';
  iosLocale: string;
  androidLocale: string;
  defaultWatermark: string;
  sampleText: string;
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  {
    code: 'en',
    nativeLabel: 'English',
    isoBadge: 'EN',
    dir: 'ltr',
    iosLocale: 'en-US',
    androidLocale: 'en-US',
    defaultWatermark: 'FOR VERIFICATION ONLY',
    sampleText:
      'Hi Alex, contact me at +1 415-555-0198 or alex.chen@company.com. SSN: 123-45-6789, IBAN: DE89370400440532013000. Key: sk-proj-AbCdEfGhIjKlMnOpQrSt1234.',
  },
  {
    code: 'vi',
    nativeLabel: 'Tiếng Việt',
    isoBadge: 'VI',
    dir: 'ltr',
    iosLocale: 'vi',
    androidLocale: 'vi',
    defaultWatermark: 'CHỈ DÙNG ĐỂ XÁC MINH',
    sampleText:
      'Chào anh Minh, liên hệ 0984 683 999 hoặc minh.vu@congty.vn. CCCD: 034092001234, STK: 19034567890123, Biển số: 30H-123.45.',
  },
  {
    code: 'ja',
    nativeLabel: '日本語',
    isoBadge: 'JA',
    dir: 'ltr',
    iosLocale: 'ja',
    androidLocale: 'ja-JP',
    defaultWatermark: '本人確認専用・転用禁止',
    sampleText:
      '佐藤様、連絡先は 090-1234-5678 または kenji.sato@example.jp です。マイナンバー: 123456789012、カード: 4532 1234 5678 9012。',
  },
  {
    code: 'de',
    nativeLabel: 'Deutsch',
    isoBadge: 'DE',
    dir: 'ltr',
    iosLocale: 'de-DE',
    androidLocale: 'de-DE',
    defaultWatermark: 'NUR ZUR VERIFIZIERUNG',
    sampleText:
      'Hallo Lukas, erreichbar unter +49 170 1234567 oder lukas.mueller@firma.de. IBAN: DE89370400440532013000, Ausweis-ID: T220001293.',
  },
  {
    code: 'ko',
    nativeLabel: '한국어',
    isoBadge: 'KO',
    dir: 'ltr',
    iosLocale: 'ko',
    androidLocale: 'ko-KR',
    defaultWatermark: '본인확인용 • 무단복제금지',
    sampleText:
      '김민수님 연락처: 010-9876-5432, 이메일 minsu.kim@corp.kr. 주민등록번호: 920814-1234567, 카드번호: 4532-1234-5678-9012.',
  },
  {
    code: 'es',
    nativeLabel: 'Español',
    isoBadge: 'ES',
    dir: 'ltr',
    iosLocale: 'es-ES',
    androidLocale: 'es-ES',
    defaultWatermark: 'SOLO PARA VERIFICACIÓN',
    sampleText:
      'Hola Sofía, llámame al +34 612 345 678 o sofia.garcia@empresa.es. DNI: 48291045Z, IBAN: ES9121000418450200051332.',
  },
  {
    code: 'fr',
    nativeLabel: 'Français',
    isoBadge: 'FR',
    dir: 'ltr',
    iosLocale: 'fr-FR',
    androidLocale: 'fr-FR',
    defaultWatermark: 'COPIE DE VÉRIFICATION',
    sampleText:
      'Bonjour Claire, joignable au +33 6 12 34 56 78 ou claire.dupont@agence.fr. IBAN: FR7630006000011234567890189, Passeport: C8492014.',
  },
  {
    code: 'zh-Hant',
    nativeLabel: '繁體中文',
    isoBadge: 'ZH',
    dir: 'ltr',
    iosLocale: 'zh-Hant',
    androidLocale: 'zh-TW',
    defaultWatermark: '僅供核對身分使用',
    sampleText:
      '陳先生您好，聯絡電話 0912-345-678，信箱 alex.chen@tech.tw。身分證字號：A123456789，卡號：4532 1234 5678 9012。',
  },
  {
    code: 'pt',
    nativeLabel: 'Português',
    isoBadge: 'PT',
    dir: 'ltr',
    iosLocale: 'pt-BR',
    androidLocale: 'pt-BR',
    defaultWatermark: 'APENAS PARA VERIFICAÇÃO',
    sampleText:
      'Olá Rafael, telefone +55 11 98765-4321 ou rafael.silva@empresa.com.br. CPF: 123.456.789-01, Cartão: 4532 1234 5678 9012.',
  },
  {
    code: 'ar',
    nativeLabel: 'العربية',
    isoBadge: 'AR',
    dir: 'rtl',
    iosLocale: 'ar-SA',
    androidLocale: 'ar',
    defaultWatermark: 'للتحقق فقط • سري',
    sampleText:
      'مرحباً خالد، للتواصل +971 50 123 4567 أو khalid@company.ae. الهوية الإماراتية: 784-1992-1234567-1، الآيبان: AE070331234567890123456.',
  },
];

const VALID_CODES = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code));

export function normalizeLanguageCode(raw?: string | null): Language | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (VALID_CODES.has(trimmed)) return trimmed as Language;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('vi')) return 'vi';
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('de')) return 'de';
  if (lower.startsWith('ko')) return 'ko';
  if (lower.startsWith('es')) return 'es';
  if (lower.startsWith('fr')) return 'fr';
  if (lower.startsWith('zh')) return 'zh-Hant';
  if (lower.startsWith('pt')) return 'pt';
  if (lower.startsWith('ar')) return 'ar';
  if (lower.startsWith('en')) return 'en';
  return null;
}

export function getLanguageMeta(code: Language): LanguageMeta {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0];
}
