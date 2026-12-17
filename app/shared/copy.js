(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.copy = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  return {
    appTitle: 'comsit',
    tagline: 'Virtually sit together. No accounts.',

    avatarTitle: 'Avatar',
    immersivePreview: 'Immersive Preview',
    randomizeAvatar: 'Randomize',
    rememberLabel: 'Remember username and avatar',
    nameLabel: 'Your name',
    roomLabel: 'Room',
    codeLabel: 'Code',
    showCode: 'Show code',
    hideCode: 'Hide code',
    fieldHint: 'Letters and numbers only, up to 24 characters.',
    join: 'Join / Sit down',
    joining: 'Looking for room...',
    connecting: 'Connecting...',

    noRoom: 'No room',
    noRoomHint: 'No one is hosting this room yet.',
    noRoomCannotHost: 'No room. Cannot host on this device. Join an active room.',
    testHosting: 'This room doesn\'t exist yet, want to try to Host?',
    test: 'YES',
    testDecline: 'NO',
    hostAudioWarning: 'This browser can\'t share screen audio. For shared sound, use Google Chrome or Edge. You can still host video without shared audio.',
    hostAnyway: 'Host without sound',
    hostAudioCancel: 'Cancel',
    contentAudioMissing: 'Shared screen audio was not captured. In Chrome/Edge on Windows or ChromeOS, choose Entire screen and tick "Share system audio" (or choose a tab and tick "Share tab audio").',
    contentAudioMissingTabOnly: 'Shared screen audio was not captured. On Linux/macOS Chrome can only capture tab audio — share a browser tab with Share tab audio enabled, or use a loopback audio device.',
    testing: 'Testing your screen...',
    testingCamera: 'Testing your camera...',
    startingRoom: 'Starting the room...',
    cannotHost: 'Cannot host on this device. Join an active room.',

    badFields: 'Letters and numbers only',
    fillFields: 'Please fill in Name, Room, and Code.',
    hidden: 'You were hidden by the host',
    hiddenNotice: 'Hidden: ',
    roomFull: 'Room is full',
    protocolMismatch: 'Please refresh the page',
    rateLimited: 'Too many attempts. Wait a moment.',
    internal: 'Connection problem. Room closed.',
    connectionLost: 'Connection lost. Room closed.',

    rotate: 'Rotate to landscape',
    portraitContinue: 'Continue anyway',

    legalRights: 'Only share content you have the right to share.',
    legalTerms: 'Terms & privacy',
    legalAbuse: 'Report abuse:',
    legalAbuseEmail: 'fl5o3b2wp@mozmail.com',

    waitingForHost: 'Waiting for host video',
    hostPaused: 'HOST HAS PAUSED STREAMING',
    videoFailed: 'Could not connect video. Try the same Wi-Fi network.',
    hosting: 'You are hosting',
    joinedAs: 'You joined as ',
    becameGuest: 'Someone else is hosting. You joined as ',
    left: 'You left.',
    roomClosed: 'Room closed',
    hostFailed: 'Sharing stopped. Room closed.',

    stopSharing: 'Stop sharing',
    leave: 'Leave',
    confirmYes: 'YES',
    confirmNo: 'NO',
    confirmLeaveHost: 'Leave? This will close the room for everyone.',
    confirmStopSharing: 'Stop sharing? This will close the room for everyone.',
    hide: 'Hide',
    privacyOff: 'Privacy mode: Off',
    privacyOn: 'Privacy mode: On',
    switchCamera: 'Switch camera',
    switchingCamera: 'Switching camera...',
    cameraSwitchFailed: 'Could not switch camera.',
    fullscreen: 'Fullscreen',
    quality: 'Quality',
    quality360: 'Quality: 360p',
    quality480: 'Quality: 480p',
    quality720: 'Quality: 720p',
    qualityAuto: 'Quality: Auto',

    rosterTitle: 'In the room',
    hostTag: 'host',
    youTag: 'you',

    micOff: 'Mic off',
    mute: 'Mute me',
    unmute: 'Unmute me',

    enterImmersive: 'Immersive theater',
    exitImmersive: 'Flat 2D',
    exitFlat: 'Flat 2D',
    options: 'Options',
    closeOptions: 'Close options',
    emotes: 'Emotes',
    stopEmote: 'Stop emote',
    stand: 'Stand up',
    standHint: 'Press SPACE to stand up',
    xrMode: 'XR 3DOF',
    xrModeExit: 'Exit XR',
    xrModeOn: 'XR 3DOF mode on',
    gyroDenied: 'Gyroscope permission denied',
    gyroUnavailable: 'Gyroscope not available',
    fullscreenExit: 'Exit fullscreen',
    emoteWave: 'Wave hello',
    emoteClap: 'Clap',
    emoteCheer: 'Cheer',
    emoteScared: 'Scared',
    immersiveHintDesktop: 'WASD move · drag mouse to look · click a seat to sit · F fullscreen · E options · 1-4 emotes',
    immersiveHintTouch: 'Left side: move · right side: drag to look · tap a seat to sit',
    immersiveUnsupported: 'Immersive mode needs WebGL in this browser.',
    controlPrefsTitle: 'Controller deadzones',
    moveDeadzoneLabel: 'Movement deadzone',
    lookDeadzoneLabel: 'Look / turn deadzone',
    controlPrefsHint: 'Saved on this device for physical thumbsticks in immersive mode. Lower is more sensitive.',
    vrAlwaysImmersive: 'VR is always immersive'
  };
}));
