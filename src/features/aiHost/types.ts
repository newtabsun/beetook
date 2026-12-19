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

export interface AiHostScreenProps {
  /** Required: closes AiHostScreen and returns to Bee Took main state in App.tsx */
  onBack: () => void;
  /** Optional: currently signed-in Bee Took user passed from App.tsx */
  onUser?: AiHostUser | null;
  /** Optional: Supabase JWT access token (passed in Authorization: Bearer header) */
  authToken?: string | null;
  /** Optional: stable per-install id so guests are identified for daily limits and history */
  deviceId?: string | null;
  /**
   * Optional override for the Edge Function URL.
   * Defaults to `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/ai-host`.
   */
  edgeFunctionUrl?: string;
  /** Optional: initial UI language (defaults to 'am' for Amharic-first users) */
  initialLanguage?: AiHostLanguage;
  /** Optional: initial conversation history loaded from Supabase or local storage */
  initialHistory?: AiHostMessage[];
  /** Optional: called whenever a conversation turn completes so host app can persist it */
  onHistoryChange?: (messages: AiHostMessage[]) => void;
  /**
   * Optional image/screenshot picker callback supplied by Bee Took app
   * (avoids adding any new native library inside aiHost/).
   */
  onPickImage?: () => Promise<AiHostImageInput | null>;
  /**
   * Optional native screen-share hook supplied by Bee Took app
   * (for example, LiveKit / Android MediaProjection capture).
   * Return true if screen sharing started, false if user declined/unavailable.
   */
  onStartScreenShare?: (reason: string) => Promise<boolean>;
  /** Optional callback to stop native screen sharing */
  onStopScreenShare?: () => void;
  /**
   * Optional: grabs the latest frame of the screen the user chose to share.
   * Used only while screen sharing is active; attached to the user's next turn.
   */
  captureScreenFrame?: () => Promise<AiHostImageInput | null>;
  /** Optional: closes the screen automatically after this long with no user speech (default 45s). */
  idleTimeoutMs?: number;
}
