import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input, Select } from '@/popup/components/ui/FormControls.js';
import CommunityNotificationSettings from '../../CommunityNotificationSettings.js';
import SettingsSection from '@/popup/components/ui/SettingsSection.js';
import InfoBlock from '@/popup/components/ui/InfoBlock.js';
import { useVKifyStore } from '@/popup/store/index.js';
import { useStorageReload } from '@/popup/hooks/core/useStorageReload.js';
import { sendMessage } from '@/shared/messaging.js';
import { COMMUNITY_STATE, COMMUNITY_ACCOUNTS, parseSidebarCommunities, communityDialogUrl, communitySenderUrl,
  type CommunityGroup, type CommunityInboxView } from '@/shared/community-inbox.js';
import CommunityPicker from './CommunityPicker.js';
import { InfoIcon, CommunitiesIcon, MessengerIcon, PinIcon, BellIcon, PlusIcon, RefreshIcon, ArrowUpIcon, FilterIcon, CheckIcon, LockIcon, SidebarIcon } from '@/popup/components/icons/Icons.js';
import './community-inbox.css';

const EMPTY: CommunityInboxView = { ownerId: '', groups: [], notices: [] };
export default function CommunityInboxPage(): React.ReactElement {
  const { t } = useTranslation('center');
  const tr = (key: string, values?: Record<string, unknown>) => t('community_inbox.' + key, values);
  const settings = useVKifyStore(s => s.settings), save = useVKifyStore(s => s.saveSetting);
  const [view, setView] = useState(EMPTY), [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [total, setTotal] = useState(0), [selected, setSelected] = useState(''), [token, setToken] = useState('');
  const [query, setQuery] = useState(''), [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const revision = useRef(0), owner = useRef('');
  const reload = useCallback(async () => {
    const request = ++revision.current;
    const result = await sendMessage({ type: 'COMMUNITY_INBOX', action: 'state' }).catch(() => undefined);
    if (request !== revision.current) return;
    if (!result?.success || !result.data?.view) { setView(EMPTY); setError('NO_ACCOUNT'); return; }
    if (owner.current && owner.current !== result.data.view.ownerId) { setGroups([]); setSelected(''); setToken(''); setTotal(0); }
    owner.current = result.data.view.ownerId; setView(result.data.view);
  }, []);
  useStorageReload([COMMUNITY_STATE, COMMUNITY_ACCOUNTS, 'vk_user_id'], reload);
  useEffect(() => () => { revision.current++; }, []);
  const stored = parseSidebarCommunities(settings.community_sidebar_groups);
  const pinned = stored?.ownerId === view.ownerId ? stored.groups : [];
  const selectPins = async (next: CommunityGroup[]) => {
    if (!view.ownerId) return;
    if (next.length > 50) { setError('PIN_LIMIT'); return; }
    const success = await save('community_sidebar_groups', JSON.stringify({ ownerId: view.ownerId, groups: next }));
    if (!success) setError('SAVE_FAILED');
  };
  const loadGroups = async (more = false) => {
    setBusy(true); setError('');
    const requestOwner = view.ownerId;
    try {
      const result = await sendMessage({ type: 'COMMUNITY_INBOX', action: 'groups', offset: more ? groups.length : 0 });
      if (requestOwner !== owner.current) return;
      if (!result?.success || !result.data?.groups) throw new Error(result?.code || 'LOAD_FAILED');
      setGroups(old => more ? [...new Map([...old, ...result.data!.groups!].map(g => [g.id, g])).values()] : result.data!.groups!);
      setTotal(result.data.total ?? 0);
    } catch { setError('LOAD_FAILED'); } finally { setBusy(false); }
  };
  const command = async (action: 'connect' | 'disconnect' | 'refresh' | 'seen', groupId?: number) => {
    setBusy(true); setError('');
    const requestOwner = view.ownerId;
    try {
      const result = await sendMessage({ type: 'COMMUNITY_INBOX', action, groupId, expectedUserId: view.ownerId,
        ...(action === 'connect' ? { token } : {}) });
      if (requestOwner !== owner.current) return;
      if (!result?.success) { setError(result?.code || result?.error || 'LOAD_FAILED'); return; }
      if (result.data?.view) setView(result.data.view);
      if (action === 'connect') setToken('');
    } catch { setError('LOAD_FAILED'); } finally { setBusy(false); }
  };
  const status = (value?: string) => tr('status.' + (value || 'waiting'));
  const notices = view.notices.filter(n => (filter === 'all' || String(n.groupId) === filter) &&
    (query.trim() === '' || (n.text + ' ' + (n.details?.sender || '') + ' ' + (view.groups.find(g => g.id === n.groupId)?.name || '')).toLowerCase().includes(query.trim().toLowerCase())));
  return <div className="community-inbox center-tool" data-vkify-anchor="community-inbox">
    <div className="ci-overview" role="status">
      <div><CommunitiesIcon /><strong>{view.groups.length}/20</strong><span>{tr('connected')}</span></div>
      <div><MessengerIcon /><strong>{view.groups.reduce((n, g) => n + (g.unread || 0), 0)}</strong><span>{tr('unread_dialogs')}</span></div>
      <div><PinIcon /><strong>{pinned.length}/50</strong><span>{tr('pinned')}</span></div>
    </div>
    {error && <p role="alert" className="ci-error">{tr('errors.' + (['NO_ACCOUNT', 'ACCESS_DENIED', 'INVALID_TOKEN', 'INVALID_GROUP', 'GROUP_LIMIT', 'PIN_LIMIT', 'ACCOUNT_CHANGED'].includes(error) ? error : 'GENERIC'))}</p>}
    <SettingsSection icon={<PlusIcon />} title={tr('connect_title')} description={tr('connect_desc')}>
      <div className="ci-content" data-vkify-anchor="community_sidebar_groups">
        {!groups.length && <button type="button" className="ct-button" disabled={busy || !view.ownerId} onClick={() => void loadGroups()}><CommunitiesIcon />{tr('load_groups')}</button>}
        {groups.length > 0 && <CommunityPicker groups={groups.map(g => ({ id: g.id, name: g.name, photo_100: g.photo }))}
          value={selected} onChange={id => { setSelected(id); setToken(''); }} disabled={busy} label={tr('select_group')} searchLabel={tr('search_groups')} emptyLabel={tr('empty_groups')} />}
        {groups.length < total && <button className="ct-button" disabled={busy} onClick={() => void loadGroups(true)}>{tr('load_more')}</button>}
        {selected && <>
        <details className="ci-key"><summary><LockIcon />{tr('token_label')}</summary><div className="ci-label"><Input type="password" autoComplete="off" spellCheck={false} value={token} maxLength={500}
          onChange={e => setToken(e.target.value)} disabled={busy} aria-label={tr('token_label')} /></div>
        <p className="ci-hint">{tr('token_help')}</p></details>
        <div className="ci-actions">
          <button type="button" className="ct-button ct-button--primary" disabled={busy || !selected || view.groups.length >= 20} onClick={() => void command('connect', Number(selected))}><MessengerIcon />{tr('connect')}</button>
          <button type="button" className="ct-button" disabled={busy || !selected || pinned.some(g => g.id === Number(selected)) || pinned.length >= 50}
            onClick={() => { const g = groups.find(g => g.id === Number(selected)); if (g) void selectPins([...pinned, g]); }}><PinIcon />{tr('pin')}</button>
        </div></>}
      </div>
    </SettingsSection>
    {view.groups.length > 0 && <SettingsSection icon={<CommunitiesIcon />} title={tr('sources_title')}>
      <ul className="ci-list">{view.groups.map(g => <li key={g.id} className="ci-source">
        <div className="ci-name"><a href={'https://vk.ru/club' + g.id} target="_blank" rel="noopener noreferrer">{g.name}</a>
          <small>{status(g.status)} · {g.hasToken ? tr('group_key') : tr('account_access')}{g.checkedAt ? ' · ' + new Date(g.checkedAt).toLocaleTimeString() : ''}</small></div>
        <span>{g.unread || 0}</span><button type="button" disabled={busy} aria-label={tr('disconnect_group', { name: g.name })} onClick={() => void command('disconnect', g.id)}>{tr('disconnect')}</button>
      </li>)}</ul>
      <div className="ci-actions ci-content"><button type="button" className="ct-button" disabled={busy || !view.groups.length} onClick={() => void command('refresh')}><RefreshIcon />{busy ? tr('loading') : tr('refresh')}</button></div>
    </SettingsSection>}
    {(view.groups.length > 0 || view.notices.length > 0) && <SettingsSection icon={<MessengerIcon />} title={tr('inbox_title')} description={tr('inbox_desc')}>
      <div className="ci-content">
        {settings.community_inbox_preview !== true && <button type="button" className="ct-button" disabled={busy}
          onClick={async () => { if (await save('community_inbox_preview', true)) await command('refresh'); }}>
          <MessengerIcon />{tr('enable_details')}
        </button>}
        {!!view.notices.length && <div className="ci-toolbar"><Input value={query} onChange={e => setQuery(e.target.value)} placeholder={tr('search')} aria-label={tr('search')} />
          <Select icon={<FilterIcon />} value={filter} onChange={e => setFilter(e.target.value)} aria-label={tr('filter')}><option value="all">{tr('all_groups')}</option>{view.groups.map(g => <option value={g.id} key={g.id}>{g.name}</option>)}</Select></div>}
        {!!view.notices.length && <button type="button" className="ct-button" disabled={busy} onClick={() => void command('seen')}><CheckIcon />{tr('seen')}</button>}
        {!notices.length && <p className="ci-empty">{tr('empty_inbox')}</p>}
        <ul className="ci-list">{notices.map(n => {
          const details = settings.community_inbox_preview === true ? n.details : undefined;
          const name = view.groups.find(g => g.id === n.groupId)?.name;
          return <li key={n.key} className={'ci-notice' + (n.seen ? ' ci-notice--seen' : '')}>
          <div className="ci-source">
            {details && <span className="ci-avatar">{details.sender.charAt(0)}
              {details.avatar && <img src={details.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }} />}
            </span>}
            <div className="ci-name">{details ? <>
              <a href={communitySenderUrl(details.senderId)} target="_blank" rel="noopener noreferrer"><strong>{details.sender}</strong></a>
              <small>{name}</small>
            </> : <strong>{name}</strong>}</div>
            <time>{new Date(n.date * 1000).toLocaleString()}</time>
          </div>
          {details ? <>
            {n.text && <p>{n.text}</p>}
            {details.forwarded > 0 && <p>{tr('forwarded')} · {details.forwarded}</p>}
            {!!details.photos.length && <div className="ci-photos">{details.photos.map(url =>
              <a href={url} key={url} target="_blank" rel="noopener noreferrer"><img src={url} loading="lazy" referrerPolicy="no-referrer" alt={tr('photo')} /></a>)}</div>}
            {details.attachments.map((a, i) => <a className="ci-file" key={i} href={a.url} target="_blank" rel="noopener noreferrer">{a.title}</a>)}
          </> : <p>{tr('private_preview')}</p>}
          <a href={communityDialogUrl(n.groupId, n.peerId)} target="_blank" rel="noopener noreferrer">{tr('open_dialog')} · {tr('unread_count', { count: n.unread })}</a>
        </li>; })}</ul>
      </div>
    </SettingsSection>}
    <SettingsSection icon={<BellIcon />} title={tr('monitoring_title')}>
      <CommunityNotificationSettings />
    </SettingsSection>
    {pinned.length > 0 && <SettingsSection icon={<SidebarIcon />} title={tr('sidebar_title')} description={tr('sidebar_desc')}>
      <ul className="ci-list">{pinned.map((g, index) => <li key={g.id} className="ci-source">
        <span className="ci-name">{g.name}</span><div className="ci-actions">
          <button type="button" disabled={index === 0} aria-label={tr('move_up', { name: g.name })} onClick={() => { const next = [...pinned]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; void selectPins(next); }}><ArrowUpIcon /></button>
          <button type="button" disabled={index === pinned.length - 1} aria-label={tr('move_down', { name: g.name })} onClick={() => { const next = [...pinned]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; void selectPins(next); }}><ArrowUpIcon className="rotate-180" /></button>
          <button type="button" aria-label={tr('unpin', { name: g.name })} onClick={() => void selectPins(pinned.filter(x => x.id !== g.id))}>{tr('remove')}</button>
        </div>
      </li>)}</ul>
    </SettingsSection>}
    <InfoBlock icon={<InfoIcon />} title={tr('privacy_title')}>{tr('privacy_desc')}</InfoBlock>
  </div>;
}
