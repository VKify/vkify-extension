import { prepareBackground } from '../../shared/prepare-background.js';
import { fetchBackgroundImage } from '../services/background-image.js';
import { decodeThemeSettings } from '../../shared/theme-payload.js';
import { BlockStatsService } from '../services/block-stats.js';
import { buildThemePatch } from '../../shared/constants/appearance.js';
import { VK_BACKGROUND_HOST_ORIGINS } from '@/shared/constants/host-permissions.js';
import { IS_FIREFOX } from '@/shared/constants/browser.js';
import { checkExtensionUpdate } from '@/background/services/extension-update.js';
import { mutateNotes } from '@/background/services/notes.js';
import { saveSettingsDocument, listSettingsDocuments, readSettingsDocument } from '../services/settings-document.js';
import { fetchTimedLyrics } from '../utils/lrclib.js';
import type { ExtensionSettings, ActivityDataEntry, ExtensionMessage } from '../../types/index.js';
import { VKTokenManager, callVKApi, isExpectedTokenError } from '../utils/vk-api.js';
import { TabsHelper } from '../utils/tabs.js';
import { StorageKey, SPY_SETTINGS_KEYS, PROFILE_SPY_SETTINGS_KEYS } from '../../shared/constants/storage-keys.js';
import type { SpyTracker } from '../services/spy-tracker.js';
import type { ProfileTracker } from '../services/profile-tracker.js';
import type { NotificationService } from '../services/notification-service.js';
import { StorageHelper } from '../utils/storage.js';
import { sanitizeFilename } from '../../shared/utils/filename.js';
import { bytesToBase64 } from '../utils/base64.js';
import {
  isVkAudioUrl,
  fetchFullSegment,
  fetchBytesLimited,
  hexToBytes,
  aesCbcDecrypt,
} from '../utils/audio-cdn.js';
import { fetchGeniusLyrics } from '../utils/lyrics.js';
import { readHeap } from '../../shared/utils/perf-memory.js';
import { bgApiTotal, bgApiLastMin } from '../utils/perf-counter.js';
import { emptyPerfContext, emptyFeatureRegistrySummary, type PerfContext, type PerfSnapshot, type FeatureRegistrySummary } from '../../shared/constants/perf.js';
import { AccountBackupService } from '../services/account-backup.js';
import type { AccountBackupState } from '../../shared/account-backup.js';
import { DialogStatsService } from '../services/dialog-stats.js';
import { AutoAddFriendsService } from '../services/auto-add-friends.js';
import { GroupParserService } from '../services/group-parser.js';
import type { SendResult, TelegramNotifier } from '../../shared/telegram-notifications/types.js';
import type { DialogStatsState } from '../../shared/dialog-stats.js';
import { SpyMessageCache, SPY_MESSAGE_CACHE_KEY } from '../services/spy-message-cache.js';
import type { CachedSpyMessage } from '../../shared/telegram-notifications/message-cache.js';
import { telegramSettingsBackup } from '../../shared/telegram-notifications/settings-backup.js';
import { CommunityInbox } from '../services/community-inbox.js';

type OkResult   = { success: true };
type ErrorResult = { success: false; error: string; code?: string };

/** Точный результат применения общей темы — позволяет вызывающей стороне
 *  сузить тип по `success` без приведения типов. */
export type ApplyThemeResult = (OkResult & { applied: string[] }) | ErrorResult;

type HandlerResult =
  | { ready: boolean }
  | (OkResult & { url: string })
  | (OkResult & import('@/shared/settings-document.js').SettingsDocumentList)
  | (OkResult & { json: string })
  | { success: true; update: import('@/shared/extension-update.js').ExtensionUpdate }
  | { success: true; notes: import('@/types/index.js').PinnedNote[] }
  | (OkResult & { state: DialogStatsState })
  | OkResult
  | ErrorResult
  | (OkResult & { settings: Record<string, unknown> })
  | (OkResult & { stats: unknown; userStatus: unknown })
  | (OkResult & { data: unknown })
  | (OkResult & { applied: string[] })
  | (OkResult & { onlineLog: unknown[]; activityLog: unknown[] })
  | (OkResult & { profileLog: unknown[] })
  | (OkResult & { stats: unknown; snapshots: unknown })
  | { token: string | null; userId: string | null; expiresAt: number | null; status: string }
  | { hasVKTabs: boolean }
  | { hasVKTab: boolean; nativeApiAvailable?: boolean; hasToken?: boolean }
  | { reloaded: boolean }
  | { count: number }
  | { pong: true; hasVKHostPermission: boolean }
  | (OkResult & { dataB64: string; mime: string })
  | (OkResult & { dataB64: string; status: number })
  | { success: false; error: string; status?: number }
  | (OkResult & { lyrics: string })
  | (OkResult & { snapshot: PerfSnapshot })
  | (OkResult & { summary: FeatureRegistrySummary })
  | (OkResult & { state: AccountBackupState })
  | { ok: boolean; error?: string }
  | { nativeApiAvailable: boolean; hasToken: boolean }
  | SendResult;

const NOOP_TELEGRAM_NOTIFIER: TelegramNotifier = {
  isConfigured: () => false,
  send: async () => ({ success: true, status: 'skipped', reason: 'not_configured' }),
};


export class MessageHandler {
  private readonly blockStats = new BlockStatsService();
  readonly spyMessageCache = new SpyMessageCache({
    read: async () => (await chrome.storage.local.get(SPY_MESSAGE_CACHE_KEY))[SPY_MESSAGE_CACHE_KEY] as { owner: string; messages: CachedSpyMessage[] } | undefined,
    write: state => chrome.storage.local.set({ [SPY_MESSAGE_CACHE_KEY]: state }),
    owner: async () => String((await chrome.storage.local.get('vk_user_id')).vk_user_id ?? ''),
  });
  private readonly spyTracker: SpyTracker;
  private readonly profileTracker: ProfileTracker;
  private readonly notificationService: NotificationService;
  private readonly telegramNotifier: TelegramNotifier;
  private notificationWindowStartedAt = 0;
  private notificationWindowCount = 0;

  /**
   * tokenManager принимается снаружи (DI).
   */
  private readonly tokenManager: VKTokenManager;
  private readonly accountBackup: AccountBackupService;
  private readonly dialogStats: DialogStatsService;
  readonly autoAddFriends: AutoAddFriendsService;
  readonly groupParser: GroupParserService;
  readonly communityInbox: CommunityInbox;

  constructor(
    spyTracker: SpyTracker,
    profileTracker: ProfileTracker,
    notificationService: NotificationService,
    tokenManager: VKTokenManager,
    telegramNotifier: TelegramNotifier = NOOP_TELEGRAM_NOTIFIER,
  ) {
    this.spyTracker = spyTracker;
    this.profileTracker = profileTracker;
    this.notificationService = notificationService;
    this.telegramNotifier = telegramNotifier;
    this.tokenManager = tokenManager;
    this.accountBackup = new AccountBackupService(tokenManager);
    this.dialogStats = new DialogStatsService(tokenManager);
    this.autoAddFriends = new AutoAddFriendsService(tokenManager);
    this.groupParser = new GroupParserService(tokenManager);
    this.communityInbox = new CommunityInbox({
      read: keys => chrome.storage.local.get(keys),
      write: data => chrome.storage.local.set(data),
      api: (method, params, owner) => callVKApi(tokenManager, method, params, 0, owner),
      notifier: telegramNotifier,
    });
  }

  isExpectedError(error: unknown): boolean {
    return isExpectedTokenError(error);
  }

  private canShowContentNotification(): boolean {
    const now = Date.now();
    if (now - this.notificationWindowStartedAt >= 60_000) {
      this.notificationWindowStartedAt = now;
      this.notificationWindowCount = 0;
    }
    if (this.notificationWindowCount >= 120) return false;
    this.notificationWindowCount++;
    return true;
  }

  async handle(
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
  ): Promise<HandlerResult> {
    if (message.type !== 'VK_TOKEN_UPDATE' && message.type !== 'RECORD_BLOCK_STATS') {
      console.log('[VKify] Background received:', message.type);
    }

    switch (message.type) {
      case 'COMMUNITY_INBOX': {
        if (message.action === 'groups') return { success: true, data: await this.communityInbox.listGroups(message.offset) };
        if (message.action === 'connect') await this.communityInbox.connect(Number(message.groupId), message.token, String(message.expectedUserId ?? ''));
        else if (message.action === 'disconnect') await this.communityInbox.disconnect(Number(message.groupId), String(message.expectedUserId ?? ''));
        else if (message.action === 'seen') await this.communityInbox.seen(String(message.expectedUserId ?? ''));
        else if (message.action === 'refresh') await this.communityInbox.check(true);
        else if (message.action !== 'state') return { success: false, error: 'INVALID_ACTION' };
        return { success: true, data: { view: await this.communityInbox.view() } };
      }
      case 'RECORD_BLOCK_STATS':
        await this.blockStats.record(message.entries);
        return { success: true };
      case 'RESET_BLOCK_STATS':
        await this.blockStats.reset();
        return { success: true };
      case 'SAVE_SETTINGS_DOCUMENT':
        return { success: true, ...await saveSettingsDocument(this.tokenManager, message.settings) };
      case 'LIST_SETTINGS_DOCUMENTS':
        return { success: true, ...await listSettingsDocuments(this.tokenManager) };
      case 'READ_SETTINGS_DOCUMENT':
        return { success: true, json: await readSettingsDocument(this.tokenManager, message.userId, message.documentId) };
      case 'START_GROUP_PARSER':
        await this.groupParser.start(message.reference, message.limit, message.expectedUserId);
        return { success: true };
      case 'STOP_GROUP_PARSER':
        await this.groupParser.stop();
        return { success: true };
      case 'LIST_PARSER_GROUPS':
        return { success: true, ...await this.groupParser.listGroups(message.offset) };
      case 'START_AUTO_ADD_FRIENDS':
        await this.autoAddFriends.start(message.options, message.acknowledged, message.source);
        return { success: true };
      case 'STOP_AUTO_ADD_FRIENDS':
        await this.autoAddFriends.stop();
        return { success: true };
      case 'CHECK_EXTENSION_UPDATE':
        return { success: true, update: await checkExtensionUpdate(message.force) };
      case 'MUTATE_NOTES':
        return { success: true, notes: await mutateNotes(message) };
      case 'GET_SETTINGS':
        return { success: true, settings: await chrome.storage.local.get(null) };

      case 'VK_TOKEN_UPDATE':
        return this.handleTokenUpdate(message.token, message.userId, message.expiresAt);

      case 'GET_VK_TOKEN':
        return this.handleGetToken();

      case 'CHECK_VK_TABS':
        return { hasVKTabs: await TabsHelper.hasVKTabs() };

      case 'GET_API_METHOD':
        return TabsHelper.getApiMethodInfo();

      case 'OPEN_TAB':
        await TabsHelper.openTab(message.url);
        return { success: true };

      case 'RELOAD_VK_TABS':
        await TabsHelper.reloadAllVKTabs();
        return { success: true };

      case 'RELOAD_ACTIVE_VK_TAB':
        return TabsHelper.reloadActiveVKTab();

      case 'WAIT_WALLPAPER_RENDER': {
        const tabs = await chrome.tabs.query({ url: ['https://*.vk.ru/*', 'https://vkvideo.ru/*', 'https://*.vkvideo.ru/*'] });
        const tab = tabs.find(tab => tab.id === sender.tab?.id) ?? tabs.find(tab => tab.active) ?? tabs[0];
        if (!tab?.id) return { ready: true }; // Saved for the next VK visit.
        try { return await chrome.tabs.sendMessage(tab.id, message); }
        catch { return { ready: false }; }
      }

      case 'CLOCK_EDIT':
        return TabsHelper.editClock();

      case 'MUSIC_LYRICS_CONTROL':
        return TabsHelper.controlLyrics(message.action, message.hint, message.doneLabel, message.target);

      case 'QUERY_VK_TABS':
        return { count: await TabsHelper.countVKTabs(message.urlPattern) };

      case 'PING': {
        let hasVKHostPermission = true;
        try {
          // Схема ДОЛЖНА совпадать с манифестом (`https://`, не `*://`) — иначе
          // contains вернёт false при реально выданном доступе (тот же набор
          // проверяет popup в useHostPermission → HOST_CHECK).
          hasVKHostPermission = await chrome.permissions.contains({
            origins: VK_BACKGROUND_HOST_ORIGINS,
          });
        } catch {
          // permissions API недоступен — на Chromium доступ выдаётся при установке
        }
        return { pong: true, hasVKHostPermission };
      }

      case 'VK_API_CALL':
        return this.handleApiCall(message.method, message.params, message.expectedUserId);

      case 'GET_DIALOG_STATS':
        try {
          return { success: true, state: await this.dialogStats.getState() };
        } catch (error) {
          return { success: false, error: (error as Error).message };
        }

      case 'START_DIALOG_STATS':
        if (message.peerIds !== undefined && (!Array.isArray(message.peerIds)
          || message.peerIds.length > 20 || !message.peerIds.every(Number.isSafeInteger))) {
          return { success: false, error: 'INVALID_SELECTION' };
        }
        await this.dialogStats.start(message.refresh, message.peerIds);
        return { success: true };

      case 'CANCEL_DIALOG_STATS':
        this.dialogStats.cancel();
        return { success: true };

      case 'START_ACCOUNT_BACKUP':
        void this.accountBackup.start(message.options).catch(error => {
          console.error('[VKify] Account backup could not start:', error);
        });
        return { success: true };

      case 'GET_ACCOUNT_BACKUP_STATE':
        return { success: true, state: await this.accountBackup.getState() };

      case 'CANCEL_ACCOUNT_BACKUP':
        await this.accountBackup.cancel();
        return { success: true };

      case 'DOWNLOAD_ACCOUNT_BACKUP':
        try {
          await this.accountBackup.download();
          return { success: true };
        } catch (error) {
          return { success: false, error: (error as Error).message };
        }

      case 'STORAGE_CHANGED':
        await TabsHelper.notifyAllVKTabs(message);
        return { success: true };

      case 'ENABLE_FEATURE':
      case 'DISABLE_FEATURE':
        await TabsHelper.sendToActiveVKTab(message);
        return { success: true };

      case 'RELOAD_FEATURES':
        await TabsHelper.notifyAllVKTabs(message);
        return { success: true };

      case 'GET_ONLINE_STATS':
        return { success: true, ...this.spyTracker.getStats() };

      case 'START_ONLINE_SPY':
        return this.handleStartSpy();

      case 'STOP_ONLINE_SPY':
        await this.spyTracker.stop();
        return { success: true };

      case 'GET_USER_ACTIVITY':
        return this.handleGetUserActivity(message.userId);

      case 'GET_SPY_LOG':
        return this.handleGetSpyLog();

      case 'CLEAR_SPY_LOG': {
        // Удаляем логи и все динамические ключи activity_{userId},
        // которые иначе накапливались бы бесконечно.
        const allData = await chrome.storage.local.get(null);
        const activityKeys = Object.keys(allData).filter(k => k.startsWith('activity_'));
        await chrome.storage.local.remove([
          StorageKey.ONLINE_SPY_LOG,
          StorageKey.ACTIVITY_SPY_LOG,
          ...activityKeys,
        ]);
        return { success: true };
      }

      case 'START_PROFILE_SPY':
        return this.handleStartProfileSpy();

      case 'STOP_PROFILE_SPY':
        await this.profileTracker.stop();
        return { success: true };

      case 'GET_PROFILE_SPY_STATS':
        return { success: true, ...this.profileTracker.getStats() };

      case 'GET_PROFILE_SPY_LOG':
        return { success: true, profileLog: await StorageHelper.getProfileSpyLog() };

      case 'CLEAR_PROFILE_SPY_LOG':
        await StorageHelper.clearProfileSpyLog();
        return { success: true };

      case 'SHOW_NOTIFICATION':
        if (
          typeof message.title !== 'string' ||
          typeof message.message !== 'string' ||
          message.title.length === 0 ||
          message.title.length > 160 ||
          message.message.length === 0 ||
          message.message.length > 1000 ||
          !this.canShowContentNotification()
        ) {
          return { success: false, error: 'Invalid notification' };
        }
        await this.notificationService.show(
          message.notifId ?? `vkify-spy-${Date.now()}`,
          message.title,
          message.message,
          1,
        );
        return { success: true };

      case 'TELEGRAM_SEND':
        if (!message.payload?.type?.startsWith('spy.')) return { success: false, status: 'error', error: 'INVALID_PAYLOAD' };
        return this.telegramNotifier.send(await this.spyMessageCache.enrich(message.payload).catch(() => message.payload));

      case 'SAVE_SETTINGS_TELEGRAM': {
        const raw = await chrome.storage.local.get(null);
        if (raw.telegram_notifications_enabled !== true) return { success: false, status: 'error', error: 'TELEGRAM_DISABLED' };
        const json = telegramSettingsBackup(raw);
        if (json.length > 2_000_000) return { success: false, status: 'error', error: 'BACKUP_TOO_LARGE' };
        return this.telegramNotifier.send({ type: 'system.settings', title: 'VKify', body: 'Резервная копия настроек VKify',
          data: { settingsDocument: json }, dedupeKey: `system.settings:${crypto.randomUUID()}` });
      }

      case 'SPY_CACHE_MESSAGES': {
        const settings = await chrome.storage.local.get(['spy_enabled', 'vk_user_id']);
        if (!settings.spy_enabled || String(settings.vk_user_id) !== message.owner || !Array.isArray(message.messages) || message.messages.length > 200 || JSON.stringify(message.messages).length > 512_000) return { success: false, error: 'Invalid spy cache' };
        await this.spyMessageCache.remember(message.messages, message.owner);
        return { success: true };
      }

      case 'TELEGRAM_TEST':
        return this.telegramNotifier.send({
          type: 'system.test',
          title: 'VKify',
          body: 'VKify подключён',
          priority: 'normal',
          dedupeKey: `system.test:${Date.now()}`,
        });

      case 'FETCH_BACKGROUND_IMAGE':
        return fetchBackgroundImage(message.url);
      case 'APPLY_SHARED_THEME':
        return this.handleApplySharedTheme(message.encoded);

      case 'GET_PERF_TELEMETRY':
        return this.handlePerfTelemetry();

      case 'GET_FEATURE_REGISTRY_SUMMARY':
        return this.handleFeatureRegistrySummary();

      case 'OPEN_PERF_DASHBOARD':
        return this.handleOpenPerfDashboard();

      case 'OPEN_MUSIC_SETTING':
        return this.handleOpenMusicSetting(message.anchor);

      case 'DOWNLOAD_VIDEO':
      case 'DOWNLOAD_ATTACHMENT':
        return this.handleDownloadVideo(message.url, message.filename);

      case 'AUDIO_FETCH_COVER':
        return this.handleFetchCover(message.url);

      case 'AUDIO_FETCH_LYRICS':
        return this.handleFetchLyrics(message.artist, message.title, message.duration);

      case 'AUDIO_FETCH_SEGMENT':
        return this.handleFetchSegment(
          message.url, message.rangeStart, message.rangeEnd,
          message.decryptKeyUrl, message.decryptIvHex,
        );

      case 'SHOW_WELCOME_MODAL':
        return this.handleInjectOptionalContent(sender.tab?.id, 'welcome-modal.js');
      case 'INJECT_THEME_MENU':
        return this.handleInjectOptionalContent(sender.tab?.id, 'theme-menu.js');
      case 'INJECT_POST_SUMMARY':
        return this.handleInjectOptionalContent(sender.tab?.id, 'post-summary.js');
      case 'INJECT_AUDIO_ENCODER':
        return this.handleInjectOptionalContent(sender.tab?.id, 'audio-encoder.js');
      case 'INJECT_VIDEO_CARD_FRAMES':
        return this.handleInjectOptionalContent(sender.tab?.id, 'video-card-frames.js');

      default:
        console.log('[VKify] Unknown message type:', (message as ExtensionMessage).type);
        return { success: false, error: 'Unknown message type' };
    }
  }


  private async handleTokenUpdate(
    token: string | undefined,
    userId: string | number | undefined,
    expiresAt: number | null | undefined,
  ): Promise<HandlerResult> {
    const safeToken =
      token === undefined ||
      (typeof token === 'string' &&
        token.length >= 50 &&
        token.length <= 300 &&
        !/\s|[\u0000-\u001f\u007f]/.test(token));
    const safeUserId =
      userId === undefined ||
      (typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0) ||
      (typeof userId === 'string' && /^[1-9]\d{0,11}$/.test(userId));
    const safeExpiry =
      expiresAt === undefined ||
      expiresAt === null ||
      (typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > 0);
    if (!safeToken || !safeUserId || !safeExpiry) {
      return { success: false, error: 'Invalid VK token update' };
    }

    const normalizedUserId = userId === undefined ? undefined : String(userId);
    await this.tokenManager.update(token, normalizedUserId, expiresAt);
    await TabsHelper.notifyPopup({ type: 'VK_TOKEN_UPDATE', token, userId: normalizedUserId, expiresAt });
    return { success: true };
  }

  private async handleGetToken(): Promise<HandlerResult> {
    const vkData = await this.tokenManager.get();

    if (!vkData.token) {
      const result = await this.tokenManager.requestFresh();
      if (result.token) {
        return this.tokenManager.get();
      }
      return { ...vkData, status: result.reason ?? 'no_token' };
    }

    return vkData;
  }

  private async handleApiCall(
    method: string,
    params: Record<string, unknown>,
    expectedUserId?: string,
  ): Promise<HandlerResult> {
    try {
      const data = await callVKApi(this.tokenManager, method, params, 0, expectedUserId);
      if (expectedUserId && method === 'messages.markAsRead' && data === 1) {
        // Cache failures must not turn a completed mutation into a retryable failure.
        await this.dialogStats.markRead(expectedUserId, Number(params.peer_id)).catch(() => undefined);
      }
      return { success: true, data };
    } catch (error) {
      const err = error as Error & { code?: string };
      return { success: false, error: err.message, code: err.code };
    }
  }

  /**
   * Performance Dashboard: запрашивает content-часть снимка у активной
   * VK-вкладки и дособирает метрики самого service worker'а. Если VK-вкладки
   * нет — context.available=false, popup покажет только background/popup-метрики.
   */
  private async handlePerfTelemetry(): Promise<HandlerResult> {
    const context = await TabsHelper.requestFromActiveVKTab<PerfContext>({
      type: 'GET_PERF_TELEMETRY',
    });

    let alarms = 0;
    try {
      alarms = (await chrome.alarms.getAll()).length;
    } catch {
      // chrome.alarms может быть недоступен — не критично
    }

    const snapshot: PerfSnapshot = {
      collectedAt: Date.now(),
      context: context ?? emptyPerfContext(),
      background: {
        heapUsedBytes: readHeap().usedBytes,
        alarms,
        onlineSpyRunning: this.spyTracker.isRunning,
        profileSpyRunning: this.profileTracker.isRunning,
        apiCalls: bgApiTotal(),
        apiCallsLastMin: bgApiLastMin(),
      },
      popup: {}, // popup допишет свой heap локально после ответа
    };

    return { success: true, snapshot };
  }

  /**
   * Performance Dashboard: проксирует запрос сводки реестра фич к активной
   * VK-вкладке. Реестр живёт в content-скрипте (per-tab), фон лишь ретранслирует.
   * Если VK-вкладки нет — summary.available=false.
   */
  private async handleFeatureRegistrySummary(): Promise<HandlerResult> {
    const summary = await TabsHelper.requestFromActiveVKTab<FeatureRegistrySummary>({
      type: 'GET_FEATURE_REGISTRY_SUMMARY',
    });
    return { success: true, summary: summary ?? emptyFeatureRegistrySummary() };
  }

  /**
   * Клик по мини-виджету в content → открыть popup на Performance Dashboard.
   * Ставим транзиентный флаг (popup при загрузке откроет нужную подстраницу) и
   * best-effort вызываем openPopup — он есть только в Chrome 127+ и требует
   * жеста; на Firefox/без жеста просто игнорируем (флаг сработает, когда юзер
   * откроет popup сам).
   */
  private async handleOpenPerfDashboard(): Promise<HandlerResult> {
    try {
      await chrome.storage.local.set({ open_perf_dashboard: true });
    } catch {
      // storage недоступен — не критично
    }
    try {
      await chrome.action?.openPopup?.();
    } catch {
      // openPopup не поддержан / нет активного окна — флаг сработает позже
    }
    return { success: true };
  }

  /** Opens the popup directly on a mini-player feature setting. */
  private async handleOpenMusicSetting(anchor: 'music_lyrics_enable' | 'music_visualizer_enable'): Promise<HandlerResult> {
    if (anchor !== 'music_lyrics_enable' && anchor !== 'music_visualizer_enable') {
      return { success: false, error: 'Invalid music setting' };
    }
    try {
      await chrome.storage.local.set({ open_popup_setting: { tab: 'center', anchor } });
    } catch {
      // The popup may still open even when transient storage is unavailable.
    }
    try {
      await chrome.action?.openPopup?.();
    } catch {
      // Unsupported browser or missing active window; consume the route next time.
    }
    return { success: true };
  }

  private async handleStartSpy(): Promise<HandlerResult> {
    const settings = await chrome.storage.local.get([...SPY_SETTINGS_KEYS]) as Partial<ExtensionSettings>;
    await this.spyTracker.loadState();
    await this.spyTracker.start(settings);
    return { success: true };
  }

  private async handleStartProfileSpy(): Promise<HandlerResult> {
    const settings = await chrome.storage.local.get([...PROFILE_SPY_SETTINGS_KEYS]) as Partial<ExtensionSettings>;
    await this.profileTracker.loadState();
    await this.profileTracker.start(settings);
    return { success: true };
  }

  private async handleGetUserActivity(userId: string): Promise<HandlerResult> {
    const result = await chrome.storage.local.get([`activity_${userId}`]);
    return {
      success: true,
      data: (result[`activity_${userId}`] as ActivityDataEntry[]) ?? [],
    };
  }

  private async handleGetSpyLog(): Promise<HandlerResult> {
    const result = await chrome.storage.local.get([
      StorageKey.ONLINE_SPY_LOG,
      StorageKey.ACTIVITY_SPY_LOG,
    ]);
    return {
      success: true,
      onlineLog: result[StorageKey.ONLINE_SPY_LOG] ?? [],
      activityLog: result[StorageKey.ACTIVITY_SPY_LOG] ?? [],
    };
  }


  async handleApplySharedTheme(encoded: string): Promise<ApplyThemeResult> {
    let sanitized: Record<string, unknown>;
    try { sanitized = decodeThemeSettings(encoded); }
    catch (error) { return { success: false, error: (error as Error).message }; }
    const patch = await prepareBackground(buildThemePatch(sanitized), fetchBackgroundImage);
    await chrome.storage.local.set(patch);
    await TabsHelper.notifyAllVKTabs({ type: 'RELOAD_FEATURES' });

    console.log('[VKify] Shared theme applied:', Object.keys(sanitized));
    return { success: true, applied: Object.keys(sanitized) };
  }

  /**
   * Граница доверия: сообщение может прислать любой content-script контекст,
   * а URL приходит из ответов VK API (страница может на них влиять). Качаем
   * только https и принудительно чистим имя файла — content-сторона тоже
   * санитизирует, но полагаться на это background не должен.
   */
  private async handleDownloadVideo(url: string, filename: string): Promise<HandlerResult> {
    try {
      if (!/^https:\/\//i.test(url)) {
        return { success: false, error: 'Недопустимый URL загрузки' };
      }
      await chrome.downloads.download({
        url,
        filename: sanitizeFilename(filename),
        conflictAction: 'uniquify',
      });
      return { success: true };
    } catch (error) {
      console.error('[VKify] Download failed:', error);
      return { success: false, error: (error as Error).message };
    }
  }

  /**
   * Тянет обложку трека (VK CDN) и возвращает её base64 — content-скрипт
   * встроит её в ID3-тег APIC. Делаем в background: в MV3 cross-origin fetch
   * из content-скрипта подпадает под CORS, а из service worker (с
   * host_permissions) — нет.
   */
  private async handleFetchCover(url: string): Promise<HandlerResult> {
    try {
      if (!/^https:\/\/([\w-]+\.)*(userapi\.com|vkuserphoto\.ru|vk\.ru|mycdn\.me)\//i.test(url)) {
        return { success: false, error: 'Недопустимый источник обложки' };
      }
      const { response: resp, bytes } = await fetchBytesLimited(url, 5 * 1024 * 1024);
      const mime  = resp.headers.get('content-type')?.split(';')[0] || 'image/jpeg';
      if (!/^image\/(?:jpeg|png|gif|webp|avif)$/i.test(mime)) {
        return { success: false, error: 'Недопустимый тип обложки' };
      }
      return { success: true, dataB64: bytesToBase64(bytes), mime };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }

  /**
   * Тянет HLS-ресурс аудио (m3u8/сегмент/ключ) и возвращает base64. Нужно для
   * Firefox: там штатный XHR-загрузчик hls.js работает в content-скрипте и
   * режется page CSP/CORS, а background с host_permissions свободен.
   *
   * Byte-range: VK раздаёт трек как ОДИН файл seg-00-a2.ts, а фрагменты плейлиста
   * — это диапазоны байт в нём.
   *
   * ВАЖНО про byte-range: hls.js инициализирует `rangeStart/rangeEnd` нулями и
   * переопределяет их только для фрагментов с `#EXT-X-BYTERANGE` (см.
   * fragment-loader.ts). У VK byte-range нет — приходит `0/0`, что значит «тяни
   * файл целиком» (штатный XHR-загрузчик при `rangeEnd=0` Range-заголовок не
   * ставит). Поэтому режем ТОЛЬКО при реальном диапазоне `rangeEnd > rangeStart`,
   * иначе отдаём весь файл. Всё через кэш по URL: один и тот же seg-файл VK
   * запрашивает на каждый фрагмент плейлиста (десятки раз) — фетчим его однажды.
   */
  private async handleFetchSegment(
    url: string,
    rangeStart?: number,
    rangeEnd?: number,
    decryptKeyUrl?: string,
    decryptIvHex?: string,
  ): Promise<HandlerResult> {
    try {
      if (!isVkAudioUrl(url)) {
        console.warn('[VKify audio] segment fetch rejected (host):', url);
        let host = '';
        try { host = new URL(url).hostname; } catch { /* malformed URL */ }
        return { success: false, error: `Недопустимый источник аудио${host ? `: ${host}` : ''}` };
      }
      if (
        rangeStart !== undefined &&
        (!Number.isSafeInteger(rangeStart) || rangeStart < 0)
      ) {
        return { success: false, error: 'Invalid audio byte range' };
      }
      if (
        rangeEnd !== undefined &&
        (!Number.isSafeInteger(rangeEnd) || rangeEnd < 0)
      ) {
        return { success: false, error: 'Invalid audio byte range' };
      }

      // VK page access does not imply access to its audio CDN in Firefox.
      if (IS_FIREFOX && chrome.permissions?.contains) {
        const resources = decryptKeyUrl ? [url, decryptKeyUrl] : [url];
        for (const resource of resources) {
          if (!isVkAudioUrl(resource)) return { success: false, error: 'Недопустимый источник ключа' };
          const origin = new URL(resource).origin;
          if (!await chrome.permissions.contains({ origins: [`${origin}/*`] })) {
            return { success: false, error: `Нет доступа к ${new URL(resource).hostname}. Откройте настройки VKify и разрешите доступ к сайтам.` };
          }
        }
      }

      const full = await fetchFullSegment(url);

      // Зашифрованный сегмент (AES-128-CBC) — расшифровываем здесь, в background:
      // WebCrypto в service worker работает в чистом realm (в content-скрипте
      // Firefox subtle.decrypt падает «Permission denied» на кросс-realm буфере).
      if (decryptKeyUrl) {
        if (!isVkAudioUrl(decryptKeyUrl)) return { success: false, error: 'Недопустимый источник ключа' };
        const { bytes: keyBytes } = await fetchBytesLimited(
          decryptKeyUrl,
          1024,
          { credentials: 'include' },
        );
        if (keyBytes.byteLength !== 16) {
          return { success: false, error: 'Invalid audio decryption key' };
        }
        if (decryptIvHex !== undefined && !/^[0-9a-f]{32}$/i.test(decryptIvHex)) {
          return { success: false, error: 'Invalid audio decryption IV' };
        }
        const plain = await aesCbcDecrypt(full, keyBytes, hexToBytes(decryptIvHex ?? ''));
        return { success: true, status: 200, dataB64: bytesToBase64(plain) };
      }

      // Реальный byte-range (rangeEnd > rangeStart) — отдаём срез; иначе весь файл.
      const hasRange = typeof rangeStart === 'number' && typeof rangeEnd === 'number' && rangeEnd > rangeStart;
      const bytes = hasRange ? full.subarray(rangeStart, Math.min(rangeEnd, full.length)) : full;

      return { success: true, status: hasRange ? 206 : 200, dataB64: bytesToBase64(bytes) };
    } catch (error) {
      console.warn('[VKify audio] segment fetch failed', url, error);
      return { success: false, error: (error as Error).message };
    }
  }

  /** Общий канал lyrics: LRCLIB с длительностью для визуализатора, Genius для ID3. */
  private async handleFetchLyrics(artist: string, title: string, duration?: number): Promise<HandlerResult> {
    if (
      typeof artist !== 'string' ||
      typeof title !== 'string' ||
      artist.length === 0 ||
      title.length === 0 ||
      artist.length > 300 ||
      title.length > 300
    ) {
      return { success: false, error: 'Invalid lyrics query' };
    }
    if (duration !== undefined) {
      if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 86400) {
        return { success: false, error: 'Invalid lyrics duration' };
      }
      return { success: true, ...await fetchTimedLyrics(artist, title, duration) };
    }
    return { success: true, lyrics: await fetchGeniusLyrics(artist, title) };
  }

  /**
   * On-demand инъекция фиксированных модулей вкладки.
   * Держит необязательный код вне content.js на
   * document_start. Идемпотентно на стороне content (глобал-гард), но повторный
   * executeScript тоже безопасен — модули защищены от повторного запуска.
   * Кадры обложек работают в MAIN через общий перехват API-ответов; энкодер
   * остаётся в ISOLATED, рядом с вызывающим его content-скриптом.
   */
  private async handleInjectOptionalContent(tabId: number | undefined, file: 'audio-encoder.js' | 'video-card-frames.js' | 'welcome-modal.js' | 'theme-menu.js' | 'post-summary.js'): Promise<HandlerResult> {
    if (typeof tabId !== 'number') {
      return { ok: false, error: 'no sender tab' };
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [file],
        world: file === 'video-card-frames.js' ? 'MAIN' : 'ISOLATED',
      });
      return { ok: true };
    } catch (error) {
      console.error('[VKify] Optional content module injection failed:', error);
      return { ok: false, error: (error as Error).message };
    }
  }

}
