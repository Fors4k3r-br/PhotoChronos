// Adaptador usado em builds PWA e Pro. O AdMob nativo só é empacotado
// quando VITE_ADMOB_NATIVE_PLUGIN=true no workflow Android Free.
const unavailable = async () => {
  throw new Error('O plugin AdMob nativo não está incluído nesta edição/build.');
};

export const AdMob = Object.freeze({
  initialize: unavailable,
  prepareRewardVideoAd: unavailable,
  showRewardVideoAd: unavailable
});
