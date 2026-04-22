import { useState, useCallback, useEffect } from 'react';
import useLocalStorage from './useLocalStorage';
import type { AppSettings } from '../types';

const defaultVideoApiId = 'default-video-1';
const defaultImageApiId = 'default-image-1';

const defaultSettings: AppSettings = {
  themeColor: '#ffffff',
  blur: 0,
  opacity: 0.05,
  cardBlur: 7,
  cardOpacity: 0.1,
  moreSearchesEnabled: false,
  videoGenerationEnabled: true,
  imageGenerationEnabled: true,
  randomSearchEnabled: false,
  randomizeOrderEnabled: false,
  easterEggUnlocked: false,
  unlimitedSearchEnabled: false,
  unlimitedSearchCount: 12,
  omniSearchUnlocked: false,
  omniSearchEnabled: false,
  searchEngine: 'gemini',
  customRefreshIconUrl: '',
  breakSafetyLimits: false,
  sakuraEffectEnabled: true,
  videoApiEndpoints: [{ id: defaultVideoApiId, name: '阿族视频整合包', url: 'http://api.yujn.cn/api/rewu.php?type=video', isActive: true, isSystem: true, isUrlHidden: true }],
  imageApiEndpoints: [
    { id: defaultImageApiId, name: '阿族的二次元福利', url: 'https://api.lolicon.app/setu/v2', isActive: true, isSystem: true, isUrlHidden: true },
    { id: 'backup-image-1', name: '阿族图片整合包', url: 'https://moe.jitsu.top/img/', isActive: true, isSystem: true, isUrlHidden: true }
  ],
  selectedVideoApiId: defaultVideoApiId,
  selectedImageApiId: defaultImageApiId,
  customMusicSources: [],
  hideOfficialMusicSources: false,
  hasSeenMediaWarning: false,
};

const SETTINGS_KEY = 'pump_app_settings';

export const useSettings = () => {
  const [settings, setSettings] = useLocalStorage<AppSettings>(SETTINGS_KEY, defaultSettings);
  const [iconClicks, setIconClicks] = useState(0);
  const [showEasterEggModal, setShowEasterEggModal] = useState(false);

  // Migration: Update old image/video API endpoints to new ones if present
  useEffect(() => {
    let shouldUpdateSettings = false;
    let newVideoEndpoints = [...settings.videoApiEndpoints];
    let newImageEndpoints = [...settings.imageApiEndpoints];

    // Check if we need to migrate or add missing fields like isActive
    const needsMigration = (api: any) => 
        api.isActive === undefined || 
        api.isUrlHidden === undefined ||
        api.name === '阿族接口' || 
        api.name === '阿族的二次元图片' || 
        api.name === '随机二次元(备用)' || 
        api.url === 'https://api.dwo.cc/api/hs_img' || 
        api.url === 'https://api.dwo.cc/api/viodes' || 
        api.url === 'http://api.yujn.cn/api/rewu.php' ||
        (api.name === '阿族的二次元福利' && !api.isSystem) ||
        (api.name === '阿族图片整合包' && !api.isSystem) ||
        (api.name === '阿族视频整合包' && !api.isSystem);

    if (newImageEndpoints.some(needsMigration) || newVideoEndpoints.some(needsMigration) || newVideoEndpoints.length === 0 || newImageEndpoints.length === 0) {
        shouldUpdateSettings = true;
        
        newVideoEndpoints = newVideoEndpoints.map(api => {
             let newApi = { ...api, isActive: api.isActive ?? true };
             if (newApi.name === '阿族接口' || newApi.url === 'https://api.dwo.cc/api/viodes' || newApi.url === 'http://api.yujn.cn/api/rewu.php' || newApi.id === defaultVideoApiId) {
                 return { ...newApi, name: '阿族视频整合包', url: 'http://api.yujn.cn/api/rewu.php?type=video', isSystem: true, isUrlHidden: true };
             }
             return { ...newApi, isUrlHidden: newApi.isUrlHidden ?? false };
        });

        newImageEndpoints = newImageEndpoints.map(api => {
             let newApi = { ...api, isActive: api.isActive ?? true };
             if (newApi.name === '阿族的二次元图片' || newApi.url === 'https://api.dwo.cc/api/hs_img' || newApi.url === 'https://api.lolicon.app/setu/v2' || newApi.id === defaultImageApiId) {
                  return { ...newApi, name: '阿族的二次元福利', url: 'https://api.lolicon.app/setu/v2', isSystem: true, isUrlHidden: true };
             }
             if (newApi.name === '随机二次元(备用)' || newApi.url === 'https://api.oick.cn/api/anime' || newApi.name === '阿族图片整合包') {
                  return { ...newApi, name: '阿族图片整合包', url: 'https://moe.jitsu.top/img/', isSystem: true, isUrlHidden: true };
             }
             return { ...newApi, isUrlHidden: newApi.isUrlHidden ?? false };
        });

        // Ensure defaults exist if list got corrupted
        if (newVideoEndpoints.length === 0) newVideoEndpoints = [...defaultSettings.videoApiEndpoints];
        if (newImageEndpoints.length === 0) newImageEndpoints = [...defaultSettings.imageApiEndpoints];
    }

    if (shouldUpdateSettings) {
        setSettings(prev => ({
            ...prev,
            videoApiEndpoints: newVideoEndpoints,
            imageApiEndpoints: newImageEndpoints
        }));
    }

    // Migration: Remove problematic domains from custom music sources
    if (settings.customMusicSources && settings.customMusicSources.length > 0) {
      let sourcesUpdated = false;
      const updatedSources = settings.customMusicSources.map(source => {
        if (source.content && (source.content.includes('api.huibq.com') || source.content.includes('api.lingchuan.com'))) {
          sourcesUpdated = true;
          let newContent = source.content;
          newContent = newContent.replace(/api\.huibq\.com/g, "blocked.api");
          newContent = newContent.replace(/api\.lingchuan\.com/g, "blocked.api");
          return { ...source, content: newContent };
        }
        return source;
      });

      if (sourcesUpdated) {
        setSettings(prev => ({
          ...prev,
          customMusicSources: updatedSources
        }));
      }
    }
  }, [settings.imageApiEndpoints, settings.videoApiEndpoints, settings.customMusicSources, setSettings]);

  const handleIconClick = useCallback(() => {
    const newClicks = iconClicks + 1;
    setIconClicks(newClicks);
    if (newClicks >= 5 && !settings.easterEggUnlocked) {
      setSettings(s => ({ ...s, easterEggUnlocked: true }));
      setShowEasterEggModal(true);
      setIconClicks(0);
    }
  }, [iconClicks, settings.easterEggUnlocked, setSettings]);

  const resetSettings = useCallback(() => {
    setSettings(defaultSettings);
  }, [setSettings]);

  return {
    settings,
    setSettings,
    showEasterEggModal,
    setShowEasterEggModal,
    handleIconClick,
    resetSettings,
    defaultSettings,
  };
};