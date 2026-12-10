/** Open the privacy dialog (from the import screen footer or Settings). A window event, like the changelog. */
export const PRIVACY_EVENT = 'burst:open-privacy';
export const openPrivacy = () => window.dispatchEvent(new Event(PRIVACY_EVENT));
