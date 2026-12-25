// Lets a layer above the pages (Desu) open the Wallet. The app registers the way; guests have none.
let handler: (() => void) | null = null;
export function setWalletNavigator(h: () => void): () => void { handler = h; return () => { if (handler === h) handler = null; }; }
export function openWallet() { handler?.(); }
