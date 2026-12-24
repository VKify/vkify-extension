import { widgetIcon } from '@/content/ui/widget-icons.js';
/**
 * Кнопка «⬇» + инлайн-статус для строк треков (классика / VKUI / плеер).
 * Клик идёт через семафор; прогресс дублируется в глобальный центр загрузок.
 *
 * Migrated to DOMObserver + selectors: якоря вставки кнопок берутся из
 * SELECTORS.music через safeQuerySelector/queryAll/findClosestVkElement.
 */

import {
  buildDownloadIconSvg,
  hideBrandTooltip, attachBrandTooltip,
  downloadCenterJobStart as jobStart,
  downloadCenterJobUpdate as jobUpdate,
  downloadCenterJobDone as jobDone,
  downloadCenterJobError as jobError,
} from '../../_shared/index.js';
import { acquireSlot, releaseSlot, activeCount } from './queue.js';
import { produceTrack, triggerDownload } from './pipeline.js';
import { requestTrackInfo } from './ipc.js';
import {
  findAudioRows, classicRowToEntry, vkuiRowToEntry, playerToEntry, findActionsContainer,
} from './dom.js';
import { queryAll, safeQuerySelector } from '@/content/core/dom/query.js';
import { findClosestVkElement } from '@/content/core/dom/dom-utils.js';
import { SELECTORS } from '@/content/selectors/index.js';
import { t as tr } from '@/content/i18n/index.js';
import { BUTTON_ATTR, STATUS_ATTR, PLAYER_ATTR, MAX_CONCURRENT } from './constants.js';
import type { TrackEntry } from './types.js';
import { renderCompactTrackProgress } from './compact-progress.js';

function extractAccessKey(entry: TrackEntry): string | undefined {
  const raw = entry.audioData[13];
  if (typeof raw !== 'string') return undefined;
  const key = raw.split('/')[0];
  return /^[a-f0-9]{16,}$/i.test(key) ? key : undefined;
}

/** Поднимает вложенный якорь до непосредственного ребёнка контейнера. */
function directChildContaining(parent: Element, node: Element | null): Element | null {
  let current = node;
  while (current && current.parentElement !== parent) current = current.parentElement;
  return current?.parentElement === parent ? current : null;
}

/**
 * Создаёт кнопку «⬇» и элемент статуса (idle/loading/done/error) с кликом через
 * семафор. Трек резолвится в момент клика (`getEntry`) — нужно для плеера, где
 * текущая запись меняется. Прогресс дублируется в глобальный центр загрузок.
 */
export function createDownloadControl(getEntry: () => TrackEntry | null, btnClass: string): {
  btn: HTMLButtonElement;
  status: HTMLElement;
  destroy: () => void;
} {
  const baseCls = `${btnClass} vkify-dl-btn`;

  const status = document.createElement('div');
  status.className = 'vkify-dl-status';
  status.setAttribute(STATUS_ATTR, '');
  const statusDot = document.createElement('span');
  statusDot.className = 'vkify-dl-status-dot';
  const statusText = document.createElement('span');
  statusText.className = 'vkify-dl-status-text';
  status.append(statusDot, statusText);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = baseCls;
  btn.setAttribute(BUTTON_ATTR, '');
  btn.setAttribute('aria-label', tr('download.music.aria'));
  attachBrandTooltip(btn, tr('download.music.aria'));

  const iconBox = document.createElement('div');
  iconBox.className = 'audio_row__icon';
  const icDl = document.createElement('span');
  icDl.className = 'vkify-dl-ic-dl';
  icDl.appendChild(buildDownloadIconSvg(20));
  const icSpin = document.createElement('span');
  icSpin.className = 'vkify-dl-ic-spin';
  const icOk = document.createElement('span');
  icOk.className = 'vkify-dl-ic-ok';
  icOk.append(widgetIcon('check', 20));
  const icErr = document.createElement('span');
  icErr.className = 'vkify-dl-ic-err';
  icErr.append(widgetIcon('close', 20));
  iconBox.append(icDl, icSpin, icOk, icErr);
  btn.appendChild(iconBox);

  let disposed = false;
  let resetTimer: number | undefined;
  const setStatus = (text: string, kind: 'load' | 'done' | 'err'): void => {
    renderCompactTrackProgress(statusText, text, kind);
    status.title = text; // полный текст по наведению (инлайн-статус обрезается)
    status.setAttribute('aria-label', text);
    status.className = `vkify-dl-status is-visible s-${kind}`;
  };
  const setIdle    = (): void => { status.className = 'vkify-dl-status'; status.title = ''; status.removeAttribute('aria-label'); btn.className = baseCls; };
  const setLoading = (t: string): void => { if (disposed) return; window.clearTimeout(resetTimer); btn.className = `${baseCls} is-loading`; setStatus(t, 'load'); };
  const setDone    = (t: string): void => { if (disposed) return; btn.className = `${baseCls} is-done`;  setStatus(t, 'done'); resetTimer = window.setTimeout(setIdle, 4000); };
  const setError   = (t: string): void => { if (disposed) return; btn.className = `${baseCls} is-error`; setStatus(t, 'err');  resetTimer = window.setTimeout(setIdle, 8000); };

  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (btn.classList.contains('is-loading')) return;

    const entry = getEntry();
    if (!entry) { setError(tr('download.music.no_track')); return; }

    hideBrandTooltip();
    const jobId = entry.trackId;
    const jobTitle = entry.performer ? `${entry.performer} — ${entry.title}` : (entry.title || tr('download.music.track'));
    jobStart(jobId, jobTitle);
    const report = (t: string): void => { setLoading(t); jobUpdate(jobId, t); };

    report(activeCount() >= MAX_CONCURRENT ? tr('download.music.queued') : tr('download.music.fetching'));
    await acquireSlot();
    try {
      report(tr('download.music.fetching'));
      const info = await requestTrackInfo(entry.trackId, extractAccessKey(entry));
      if (!info?.url) throw new Error(tr('music.link_unavailable'));
      const resolvedEntry: TrackEntry = {
        trackId: info.trackId,
        title: info.title,
        performer: info.performer,
        coverUrl: info.coverUrl || entry.coverUrl,
        duration: info.duration,
        audioData: info.audioData ?? entry.audioData,
        cachedUrl: info.url,
      };
      const { filename, parts, ext, mime } = await produceTrack(resolvedEntry, report);
      report(tr('download.music.saving'));
      triggerDownload(parts, `${filename}.${ext}`, mime);
      setDone(tr('download.music.done'));
      jobDone(jobId, tr('download.music.done'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : tr('download.common.error');
      setError(msg);
      jobError(jobId, msg);
    } finally {
      releaseSlot();
    }
  });

  return { btn, status, destroy: () => { disposed = true; window.clearTimeout(resetTimer); btn.remove(); status.remove(); } };
}

// ── Классический интерфейс (.audio_row[data-full-id]) ───────────────────────────

function injectClassicButton(row: Element, entry: TrackEntry): void {
  if (row.querySelector(`[${BUTTON_ATTR}]`)) return;
  const actions = findActionsContainer(row);
  if (!actions) return;

  const { btn, status } = createDownloadControl(() => entry, 'audio_row__action');

  // Статус — внутрь элемента длительности (наследует VK-поведение видимости).
  const duration = safeQuerySelector(SELECTORS.music.rowDuration, row);
  if (duration) duration.appendChild(status);
  else (findClosestVkElement(actions, SELECTORS.music.rowInfo) ?? actions).appendChild(status);

  // Кнопка — перед «Ещё».
  const moreBtn = safeQuerySelector(SELECTORS.music.rowMore, actions);
  const moreAnchor = directChildContaining(actions, moreBtn);
  if (moreAnchor) actions.insertBefore(btn, moreAnchor);
  else actions.appendChild(btn);
}

export function injectClassicButtons(): void {
  for (const row of findAudioRows()) {
    const entry = classicRowToEntry(row);
    if (entry) injectClassicButton(row, entry);
  }
}

// ── Новый VKUI-интерфейс ([class*="vkitAudioRow__root"]) ─────────────────────────

export function injectVkuiButtons(): void {
  for (const row of queryAll(SELECTORS.music.vkuiRoot)) {
    if (row.querySelector(`[${BUTTON_ATTR}]`)) continue;

    // VK mounts its action group on hover. Wait for that group; placing the
    // control in the duration slot makes it a separate, always visible action.
    const group = safeQuerySelector(SELECTORS.music.vkuiActions, row) ?? findActionsContainer(row);
    if (!group) continue;

    const entry = vkuiRowToEntry(row);
    if (!entry) continue;

    // VKUI управляет доступностью действий через прямые дочерние обёртки
    // группы. Копируем структуру соседней кнопки, не завязываясь на vkit-хеш.
    const sample = Array.from(group.querySelectorAll('button')).find(button =>
      button.parentElement?.parentElement === group,
    ) ?? group.querySelector('button');
    const btnClass = (sample?.className ?? 'vkuiIconButton__host').replace(/\bvkify-dl-btn\b/, '').trim();
    const { btn, status } = createDownloadControl(() => vkuiRowToEntry(row), btnClass);
    if (sample?.getAttribute('style')) btn.setAttribute('style', sample.getAttribute('style')!);

    // Статус — рядом с длительностью; если её нет, остаёмся в actions-группе.
    // Хешированный `vkitAudioRow__after` для этого не нужен.
    const statusHost = safeQuerySelector(SELECTORS.music.vkuiDuration, row)?.parentElement ?? group;
    statusHost.appendChild(status);

    // Кнопка — в такой же обёртке, перед кнопкой меню.
    const nativeWrap = sample?.parentElement?.parentElement === group
      ? sample.parentElement : null;
    const wrap = nativeWrap ? document.createElement(nativeWrap.tagName) : document.createElement('div');
    if (nativeWrap) {
      wrap.className = nativeWrap.className;
      if (nativeWrap.getAttribute('style')) wrap.setAttribute('style', nativeWrap.getAttribute('style')!);
    }
    wrap.setAttribute('data-vkify-adl-wrap', '');
    wrap.appendChild(btn);
    const menuButton = group.querySelector(SELECTORS.music.menuButton);
    const menuAnchor = directChildContaining(group, menuButton) ?? group.lastElementChild;
    if (menuAnchor?.parentElement === group) group.insertBefore(wrap, menuAnchor);
    else group.appendChild(wrap);
  }
}

// ── Кнопка в плеере (AudioPlayerBlock) ──────────────────────────────────────────

export function injectPlayerButton(): void {
  // Класс контейнера хеширован (…__audioButtons--XXXX) → ищем по подстроке.
  // На странице может быть несколько плееров (мини-плеер в шапке + плеер на
  // странице) — вставляем во ВСЕ группы кнопок, а не только в первую.
  for (const group of queryAll(SELECTORS.music.playerButtons)) {
    if (findClosestVkElement(group, SELECTORS.music.albumModal)) continue;
    if (group.querySelector(`[${PLAYER_ATTR}]`)) continue;

    const sample = group.querySelector('button');
    const btnClass = (sample?.className ?? 'vkuiIconButton__host').replace(/\bvkify-dl-btn\b/, '').trim();
    const { btn } = createDownloadControl(() => playerToEntry(group), btnClass);
    btn.setAttribute(PLAYER_ATTR, '');
    if (sample?.getAttribute('style')) btn.setAttribute('style', sample.getAttribute('style')!);
    group.appendChild(btn);
  }
}
