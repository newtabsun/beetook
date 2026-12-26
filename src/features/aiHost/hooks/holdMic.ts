/** Only browsers need this, see holdMic.web.ts. */
export const holdMic = async (): Promise<() => void> => () => undefined;
