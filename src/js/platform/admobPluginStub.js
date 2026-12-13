// Adaptador usado em builds PWA e Pro. O AdMob nativo só é empacotado
// quando VITE_ADMOB_NATIVE_PLUGIN=true no workflow Android Free.
const unavailable = async () => {
  throw new Error('O plugin AdMob nativo não está incluído nesta edição/build.');
};

export const AdmobConsentStatus = Object.freeze({ REQUIRED: 'REQUIRED', NOT_REQUIRED: 'NOT_REQUIRED', OBTAINED: 'OBTAINED', UNKNOWN: 'UNKNOWN' });

export const AdMob = Object.freeze({
  requestConsentInfo: unavailable,
  showConsentForm: unavailable,
  showPrivacyOptionsForm: unavailable,
  initialize: unavailable,
  prepareRewardVideoAd: unavailable,
  showRewardVideoAd: unavailable
});
