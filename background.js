// Background service worker for MiMic extension
// Handles window creation and management

// The marker identifies an extension-created popup before YouTube starts its
// document. It allows the declarative MAIN-world playback guard to run at
// document_start without affecting the user's normal YouTube tabs.
const MIMIC_WINDOW_PARAM = 'mimicWindow';
const MIMIC_MUTED_PARAM = 'mimicMuted';
const MIMIC_LAUNCH_PARAM = 'mimicLaunch';

// Default approved channels — seeded into chrome.storage.sync on install
// (mirrors DEFAULT_CHANNELS in options.js)
const DEFAULT_CHANNELS = [
  '/@halfbrewed',
  '/@nexpo',
  '/@soupysoupx',
  '/@bazamalam',
  '/@emortalmarcus',
  '/@sodagirl',
  '/@muldered',
  '/@dissemiotic',
  '/@wowmanzz',
  '/@seedbutter',
  '/@4plus419',
  '/@nightmind',
  '/@antthonygallego',
  '/@minaxa',
  '/@wendigoon',
  '/@wendigames',
  '/@catman_vhs',
  '/@crowmudgeon',
  '/@tmetal2854',
  '/@mythonics',
  '/@reapestrella',
  '/@danielprofeta',
  '/@sunflower41xd',
  '/@bdstudios8700',
  '/@johnxwoodcat',
  '/@codexcurse',
  '/@thenightarchives4148',
  '/@thathorrordude101',
  '/@thatguyzanyt',
  '/@m3owyt',
  '/@tedorate',
  '/@abashortfilms',
  '/@gearisko',
  '/@jaybird160',
  '/@nightmaremasterclass',
  '/@gr33nmansam',
  '/@drippyghost',
  '/@gear2nd',
  '/@gl1tchw1tch',
  '/@swift3dge',
  '/@littleredsm',
  '/@mrcow',
  '/@thatsma2',
  '/@technoyukionna',
  '/@machimanx50',
  '/@playmaster_plus',
  '/@necrowsys',
  '/@cursedcontent',
  '/@azurotalks',
  '/@waveshorror',
  '/@404archiveyt',
  '/@bravelittlejimmy',
  '/@desolartv'
];

function withMimicWindowMarker(url, shouldMute, launchId = crypto.randomUUID()) {
  const markedUrl = new URL(url);
  markedUrl.searchParams.set(MIMIC_WINDOW_PARAM, '1');
  markedUrl.searchParams.set(MIMIC_LAUNCH_PARAM, launchId);
  if (shouldMute) {
    // A muted HTML media element can begin playback without a page gesture.
    // This is distinct from the tab-level mute applied after window creation.
    markedUrl.searchParams.set(MIMIC_MUTED_PARAM, '1');
  }
  return markedUrl.href;
}

function getYouTubeVideoId(url) {
  try {
    const parsedUrl = new URL(url);
    return parsedUrl.searchParams.get('v') || '';
  } catch {
    return '';
  }
}

function manageMimicWindow({ tabId, windowId, originalWindowId, mimicUrl, shouldMute, shouldMinimize }) {
  if (shouldMute) {
    chrome.tabs.update(tabId, { muted: true });
    console.log('[MiMic] Tab muted');
  } else {
    console.log('[MiMic] Muting disabled by user');
  }

  if (shouldMinimize) {
    const minimizeDelay = Math.floor(Math.random() * 6001) + 9000; // 9000–15000 ms
    console.log('[MiMic] Minimizing after', minimizeDelay, 'ms');
    setTimeout(() => {
      chrome.windows.update(windowId, { state: 'minimized' }, () => {
        if (chrome.runtime.lastError) {
          console.log('[MiMic] Could not minimize window (already closed):', chrome.runtime.lastError.message);
          return;
        }
        console.log('[MiMic] Window minimized');

        chrome.windows.update(originalWindowId, { state: 'maximized' }, () => {
          if (chrome.runtime.lastError) {
            console.log('[MiMic] Could not maximize original window:', chrome.runtime.lastError.message);
            return;
          }
          console.log('[MiMic] Original window maximized to 100%');
        });
      });
    }, minimizeDelay);
  } else {
    console.log('[MiMic] Minimization disabled by user');
  }

  // A title can change repeatedly while the requested YouTube page initializes.
  // Only a different watch ID proves that YouTube auto-advanced the video.
  if (!mimicUrl.includes('list')) {
    const requestedVideoId = getYouTubeVideoId(mimicUrl);

    chrome.tabs.onUpdated.addListener(function autoAdvanceWatcher(updatedTabId, info) {
      if (updatedTabId !== tabId || !info.url || !requestedVideoId) return;

      const observedVideoId = getYouTubeVideoId(info.url);
      if (observedVideoId && observedVideoId !== requestedVideoId) {
        console.log('[MiMic] Watch URL changed from', requestedVideoId, 'to', observedVideoId, '— pausing auto-advanced video');
        chrome.tabs.onUpdated.removeListener(autoAdvanceWatcher); // fire once only

        chrome.scripting.executeScript({
          target: { tabId: tabId },
          world: 'MAIN',
          func: () => { window.postMessage({ action: 'mimicForcePause' }, '*'); }
        }, () => {
          if (chrome.runtime.lastError) {
            console.log('[MiMic] Could not send forcePause:', chrome.runtime.lastError.message);
          }
        });
      }
    });
  }
}

function registerDirectMimicWindow({ sourceTab, launchId, mimicUrl, shouldMute, shouldMinimize, attempt = 0 }) {
  chrome.tabs.query({}, (tabs) => {
    const directPopupTab = tabs.find((tab) => {
      try {
        return new URL(tab.url).searchParams.get(MIMIC_LAUNCH_PARAM) === launchId;
      } catch {
        return false;
      }
    });

    if (directPopupTab?.id && directPopupTab.windowId !== undefined) {
      console.log('[MiMic] Registering popup opened from the confirmation gesture');
      manageMimicWindow({
        tabId: directPopupTab.id,
        windowId: directPopupTab.windowId,
        originalWindowId: sourceTab.windowId,
        mimicUrl,
        shouldMute,
        shouldMinimize
      });
      return;
    }

    if (attempt < 20) {
      setTimeout(() => {
        registerDirectMimicWindow({ sourceTab, launchId, mimicUrl, shouldMute, shouldMinimize, attempt: attempt + 1 });
      }, 100);
    } else {
      console.warn('[MiMic] Could not locate the popup opened from the confirmation gesture');
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'registerDirectMimicWindow') {
    if (!sender.tab || !message.launchId || !message.url) {
      sendResponse({ success: false, error: 'Missing popup registration details' });
      return false;
    }

    registerDirectMimicWindow({
      sourceTab: sender.tab,
      launchId: message.launchId,
      mimicUrl: message.url,
      shouldMute: message.shouldMute === true,
      shouldMinimize: message.shouldMinimize !== false
    });
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'openMimicWindow') {
    const mimicUrl = message.url;
    const shouldMinimize = message.shouldMinimize ?? true; // default true
    const shouldMute = message.shouldMute ?? true; // default true
    const markedMimicUrl = withMimicWindowMarker(mimicUrl, shouldMute);
    
    console.log('[MiMic Background] Received - shouldMute:', message.shouldMute, 'resolved to:', shouldMute);
    console.log('[MiMic Background] Received - shouldMinimize:', message.shouldMinimize, 'resolved to:', shouldMinimize);
    
    // Get current window to calculate dimensions and store reference
    chrome.windows.getCurrent((currentWindow) => {
      const originalWindowId = currentWindow.id;
      const width = Math.floor(currentWindow.width * 0.15);
      const height = Math.floor(currentWindow.height * 0.15);
      
      // Create new window with 15% dimensions
      chrome.windows.create({
        url: markedMimicUrl,
        type: 'popup',
        width: width,
        height: height,
        focused: true,
        state: 'normal'
      }, (newWindow) => {
        const windowId = newWindow.id;
        const tabId = newWindow.tabs[0].id;
        manageMimicWindow({
          tabId,
          windowId,
          originalWindowId,
          mimicUrl,
          shouldMute,
          shouldMinimize
        });
      });
    });
    
    sendResponse({ success: true });
  }
  
  return true; // Keep message channel open for async response
});

function isYouTubeUrl(url) {
  return typeof url === 'string' && url.startsWith('https://www.youtube.com/');
}

function updateEngenderMenuItem(tabId) {
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError) return;
    chrome.contextMenus.update('engenderMimic', {
      enabled: isYouTubeUrl(tab.url)
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'engenderMimic',
    title: 'Spawn a MiMic',
    contexts: ['action'],
    enabled: false
  });

  // Seed the default approved channels on first install so content scripts and
  // the options page have a list before the user saves anything. An existing
  // list is never overwritten, including one the user deliberately cleared.
  chrome.storage.sync.get(['approvedChannels'], (result) => {
    if (chrome.runtime.lastError) {
      console.log('[MiMic] Could not read approved channels during install:', chrome.runtime.lastError.message);
      return;
    }
    if (Array.isArray(result.approvedChannels)) return;

    chrome.storage.sync.set({ approvedChannels: DEFAULT_CHANNELS }, () => {
      if (chrome.runtime.lastError) {
        console.log('[MiMic] Could not seed default channels:', chrome.runtime.lastError.message);
        return;
      }
      console.log('[MiMic] Seeded default approved channels:', DEFAULT_CHANNELS.length);
    });
  });
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  updateEngenderMenuItem(activeInfo.tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].id === tabId) {
        chrome.contextMenus.update('engenderMimic', {
          enabled: isYouTubeUrl(changeInfo.url)
        });
      }
    });
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'engenderMimic' && tab.id) {
    chrome.tabs.sendMessage(tab.id, { action: 'openEngenderMimicWindow' }, () => {
      if (chrome.runtime.lastError) {
        console.log('[MiMic] Could not send openEngenderMimicWindow:', chrome.runtime.lastError.message);
      }
    });
  }
});
