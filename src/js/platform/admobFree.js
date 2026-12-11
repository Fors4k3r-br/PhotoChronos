// Controle da cota Free e integração Rewarded do AdMob.
// O plugin nativo é incluído somente no build Android Free; os demais builds
// usam um adaptador inerte configurado pelo Vite.
import { AdMob } from '@capacitor-community/admob';

export const FREE_DAILY_PHOTO_LIMIT = 10;
export const FREE_REWARD_BONUS_PHOTOS = 10;

const DEFAULT_TEST_REWARDED_UNIT_ID = 'ca-app-pub-3940256099942544/5224354917';
const STORAGE_KEY_DAILY = 'photochronos_free_daily_usage_v1';

let admobInitPromise = null;
let volatileUsageRecord = null;

export function getAppEdition() {
  const raw = String(import.meta.env?.VITE_APP_EDITION || '').trim().toLowerCase();
  return raw === 'free' ? 'free' : 'pro';
}

export function isFreeEdition() {
  return getAppEdition() === 'free';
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

async function ensureAdMobReady() {
  if (!admobInitPromise) {
    admobInitPromise = AdMob.initialize({})
      .catch(error => {
        admobInitPromise = null;
        throw error;
      });
  }
  await admobInitPromise;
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

  try {
    await ensureAdMobReady();
    await AdMob.prepareRewardVideoAd({
      adId,
      isTesting: adId === DEFAULT_TEST_REWARDED_UNIT_ID
    });

    // O plugin resolve esta Promise somente quando a recompensa é concedida.
    // Fechamento sem recompensa e falhas rejeitam a Promise.
    const reward = await AdMob.showRewardVideoAd();
    const rewarded = isValidReward(reward);
    return {
      ok: rewarded,
      rewarded,
      reward: rewarded ? { type: reward.type, amount: Number(reward.amount) } : null,
      reason: rewarded ? null : 'invalid-reward-payload'
    };
  } catch (error) {
    return {
      ok: false,
      rewarded: false,
      reason: error?.code || 'ad-unavailable'
    };
  }
}
