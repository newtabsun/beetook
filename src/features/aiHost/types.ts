export type AiHostLanguage = 'am' | 'en';

export type VoicePersona =
  | 'young_male'
  | 'elder_male'
  | 'young_female'
  | 'elder_female';

export interface AiHostUser {
  id: string;
  displayName?: string | null;
  followersCount?: number;
  totalViews?: number;
  partnerLevel?: 'none' | 'L1' | 'L2' | string;
  isVip?: boolean;
}

export interface AiHostImageInput {
  /** Raw base64 string (without data URL prefix) */
  base64: string;
  /** e.g. 'image/jpeg' | 'image/png' | 'image/webp' */
  mimeType: string;
  /** Local preview URI (optional) */
  uri?: string;
}

export interface AiHostMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  hasImage?: boolean;
}

export interface AiHostResponse {
  replyText: string;
  userTranscript?: string;
  audioBase64?: string;
  audioMimeType?: string;
  voicePersona: VoicePersona;
  needsScreenHelp?: boolean;
  screenHelpReason?: string;
}
