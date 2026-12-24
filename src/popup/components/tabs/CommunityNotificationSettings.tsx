import { useTranslation } from 'react-i18next';
import { useVKifyStore } from '@/popup/store/index.js';
import { BellIcon, EyeIcon, TelegramIcon } from '../icons/Icons.js';
import SettingRow from '../ui/SettingRow.js';

export default function CommunityNotificationSettings() {
  const { t } = useTranslation('center');
  const tr = (key: string) => t('community_inbox.' + key);
  const settings = useVKifyStore(s => s.settings);
  return (
    <div className="settings-list">
      <SettingRow icon={<BellIcon />} id="community_inbox_enabled" title={tr('enabled')} description={tr('enabled_desc')} showDocs={false} />
      <SettingRow icon={<EyeIcon />} id="community_inbox_preview" title={tr('preview')} description={tr('preview_desc')} showDocs={false} />
      <SettingRow icon={<TelegramIcon />} id="community_inbox_telegram" title={tr('telegram')} description={tr('telegram_desc')} showDocs={false}
        disabled={settings.telegram_notifications_enabled !== true || (settings.community_inbox_enabled !== true && settings.community_inbox_telegram !== true)} />
      {settings.telegram_notifications_enabled !== true && <p className="px-4 pb-3 text-xs">{tr('telegram_setup')}</p>}
    </div>
  );
}
