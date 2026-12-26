/** Every recording asks the browser for the microphone again. While one line stays open, it does not ask the person again. */
export const holdMic = async (): Promise<() => void> => {
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); return () => s.getTracks().forEach((t) => t.stop()); } catch { return () => undefined; }
};
