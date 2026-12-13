// Controle da cota Free e integração Rewarded do AdMob.
// O plugin nativo é incluído somente no build Android Free; os demais builds
// usam um adaptador inerte configurado pelo Vite.
import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';

export const FREE_DAILY_PHOTO_LIMIT = 10;
export const FREE_REWARD_BONUS_PHOTOS = 10;

const DEFAULT_TEST_REWARDED_UNIT_ID = 'ca-app-pub-3940256099942544/5224354917';
const STORAGE_KEY_DAILY = 'photochronos_free_daily_usage_v1';

let admobInitPromise = null;
let consentInfoPromise = null;
let privacyOptionsRequired = false;
let volatileUsageRecord = null;

export function getAppEdition() {
  const raw = String(import.meta.env?.VITE_APP_EDITION || '').trim().toLowerCase();
  return raw === 'free' || raw === 'pro' ? raw : 'unknown';
}

export function isFreeEdition() {
  return getAppEdition() === 'free';
}

export function isAppEditionConfigured() {
  return getAppEdition() !== 'unknown';
}

// A cota depende de armazenamento persistente. Se ele não estiver disponível
// ou o registro estiver corrompido, o Free não inicia uma nova exportação.
export function assertFreeQuotaStorage() {
  if (!isFreeEdition()) return true;
  try {
    const storage = globalThis.localStorage;
    if (!storage) throw new Error('Armazenamento local indisponível.');
    const probeKey = `${STORAGE_KEY_DAILY}_probe`;
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    const raw = storage.getItem(STORAGE_KEY_DAILY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.date !== 'string' || !Number.isFinite(Number(parsed.count)) || Number(parsed.count) < 0) {
        throw new Error('Registro da cota diária inválido.');
      }
    }
    return true;
  } catch (error) {
    const wrapped = new Error(`Não foi possível validar a cota diária do PhotoChronos Free. Nenhuma foto foi processada. ${error?.message || ''}`.trim());
    wrapped.code = 'free-quota-storage-unavailable';
    throw wrapped;
  }
}

export function isNativeAndroidApp() {
  try {
    return Boolean(
      typeof window !== 'undefined' &&
      window.Capacitor?.isNativePlatform?.() &&
      window.Capacitor?.getPlatform?.() === 'android'
    );
  } catch {
    return false;
  }
}

function todayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readUsageRecord() {
  const key = todayKey();
  if (volatileUsageRecord?.date === key) return volatileUsageRecord;
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY_DAILY);
    if (!raw) return { date: key, count: 0 };
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.date !== key) return { date: key, count: 0 };
    const count = Number(parsed.count);
    return {
      date: key,
      count: Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
    };
  } catch {
    return { date: key, count: 0 };
  }
}

function writeUsageRecord(count) {
  const record = {
    date: todayKey(),
    count: Math.max(0, Math.floor(Number(count) || 0))
  };
  volatileUsageRecord = record;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY_DAILY, JSON.stringify(record));
  } catch {
    // Fallback apenas durante a sessão se o navegador bloquear armazenamento.
    // A cota local não é uma proteção antifraude contra limpeza dos dados.
  }
  return record;
}

export function getFreeDailyUsedCount() {
  return readUsageRecord().count;
}

export function getFreeDailyRemainingCount(limit = FREE_DAILY_PHOTO_LIMIT) {
  return Math.max(0, limit - getFreeDailyUsedCount());
}

/** Registra somente fotos que já tiveram o salvamento confirmado. */
export function recordFreePhotosProcessed(addedCount) {
  if (!isFreeEdition()) return 0;
  const increment = Math.max(0, Math.floor(Number(addedCount) || 0));
  if (increment === 0) return getFreeDailyUsedCount();
  return writeUsageRecord(getFreeDailyUsedCount() + increment).count;
}

export function getRewardedAdUnitId() {
  const configured = String(import.meta.env?.VITE_ADMOB_REWARDED_UNIT_ID || '').trim();
  // ID de teste automático somente em desenvolvimento. Em produção, ausência
  // de configuração significa anúncio indisponível, nunca recompensa grátis.
  if (configured) return configured;
  return import.meta.env?.DEV ? DEFAULT_TEST_REWARDED_UNIT_ID : '';
}

function isValidReward(reward) {
  if (!reward || typeof reward !== 'object') return false;
  const type = typeof reward.type === 'string' ? reward.type.trim() : '';
  const amount = Number(reward.amount);
  return type.length > 0 && Number.isFinite(amount) && amount > 0;
}

export function hasRequiredPrivacyOptions() {
  return privacyOptionsRequired;
}

export async function initializeFreeAdConsent() {
  if (!isFreeEdition() || !isNativeAndroidApp()) return false;
  try {
    return await ensureConsentAllowsAds();
  } catch (error) {
    console.warn('[PhotoChronos][AdMob][UMP] Não foi possível atualizar o consentimento:', {
      code: error?.code ?? 'unknown', message: error?.message || String(error)
    }, error);
    return false;
  }
}

export async function showAdMobPrivacyOptions() {
  if (!isFreeEdition() || !isNativeAndroidApp() || !privacyOptionsRequired) return false;
  await AdMob.showPrivacyOptionsForm();
  consentInfoPromise = null;
  const info = await AdMob.requestConsentInfo();
  privacyOptionsRequired = info?.privacyOptionsRequirementStatus === 'REQUIRED';
  return true;
}

async function ensureConsentAllowsAds() {
  if (!consentInfoPromise) {
    consentInfoPromise = (async () => {
      let info = await AdMob.requestConsentInfo();
      if (info?.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) {
        info = await AdMob.showConsentForm();
      }
      privacyOptionsRequired = info?.privacyOptionsRequirementStatus === 'REQUIRED';
      const canRequestAds = info?.canRequestAds === true;
      console.info('[PhotoChronos][AdMob][UMP] Estado do consentimento:', {
        status: info?.status ?? 'unknown',
        isConsentFormAvailable: info?.isConsentFormAvailable === true,
        canRequestAds,
        privacyOptionsRequired
      });
      // Se UMP ainda não autorizou anúncios, não manter false em cache: uma
      // nova tentativa poderá atualizar o estado após a conclusão do formulário.
      if (!canRequestAds) consentInfoPromise = null;
      return canRequestAds;
    })().catch(error => {
      consentInfoPromise = null;
      throw error;
    });
  }
  return consentInfoPromise;
}

export async function showFreeRewardedAd() {
  if (!isFreeEdition()) {
    return { ok: false, rewarded: false, reason: 'not-free-edition' };
  }
  if (!isNativeAndroidApp()) {
    return { ok: false, rewarded: false, reason: 'native-android-only' };
  }

  const adId = getRewardedAdUnitId();
  if (!adId) {
    return { ok: false, rewarded: false, reason: 'missing-ad-unit-id' };
  }

  let stage = 'consent';
  try {
    console.info('[PhotoChronos][AdMob] Iniciando solicitação de anúncio recompensado.', {
      platform: 'android',
      edition: getAppEdition(),
      adUnitConfigured: Boolean(adId),
      usingGoogleTestUnit: adId === DEFAULT_TEST_REWARDED_UNIT_ID,
      online: typeof navigator === 'undefined' ? null : navigator.onLine
    });

    const canRequestAds = await ensureConsentAllowsAds();
    if (!canRequestAds) {
      const error = new Error('O consentimento UMP ainda não autorizou a solicitação de anúncios.');
      error.code = 'consent-not-granted';
      throw error;
    }

    stage = 'initialize';
    console.info('[PhotoChronos][AdMob] Inicializando SDK nativo.', { stage });
    if (!admobInitPromise) {
      admobInitPromise = AdMob.initialize({})
        .catch(error => {
          admobInitPromise = null;
          throw error;
        });
    }
    await admobInitPromise;

    stage = 'prepare';
    console.info('[PhotoChronos][AdMob] Solicitando carregamento do anúncio.', { stage });
    await AdMob.prepareRewardVideoAd({
      adId,
      isTesting: adId === DEFAULT_TEST_REWARDED_UNIT_ID
    });

    // O plugin resolve esta Promise somente quando a recompensa é concedida.
    // Fechamento sem recompensa e falhas rejeitam a Promise.
    stage = 'show';
    console.info('[PhotoChronos][AdMob] Anúncio carregado; solicitando exibição.', { stage });
    const reward = await AdMob.showRewardVideoAd();
    const rewarded = isValidReward(reward);
    console.info('[PhotoChronos][AdMob] Resultado da exibição:', {
      rewarded,
      rewardType: rewarded ? reward.type : null,
      rewardAmount: rewarded ? Number(reward.amount) : null
    });
    return {
      ok: rewarded,
      rewarded,
      reward: rewarded ? { type: reward.type, amount: Number(reward.amount) } : null,
      reason: rewarded ? null : 'invalid-reward-payload',
      diagnostic: rewarded ? null : { stage: 'reward-validation', code: 'invalid-reward-payload', message: 'O SDK concluiu a exibição, mas não retornou uma recompensa válida.' }
    };
  } catch (error) {
    const diagnostic = {
      stage,
      code: error?.code ?? error?.errorCode ?? error?.codeString ?? 'unknown',
      message: error?.message || error?.localizedDescription || String(error),
      name: error?.name || 'Error'
    };
    console.warn('[PhotoChronos][AdMob] Falha no anúncio premiado:', diagnostic, error);
    return {
      ok: false,
      rewarded: false,
      reason: String(diagnostic.code),
      diagnostic
    };
  }
}
