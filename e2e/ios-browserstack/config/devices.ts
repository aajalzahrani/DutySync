export type IosDevice = {
  id: string;
  deviceName: string;
  osVersion: string;
  className: string;
  cameraPermissionDecision: 'allow' | 'deny';
};

export const IOS_DEVICE_MATRIX: IosDevice[] = [
  {
    id: 'iphone-13-mini-ios-15',
    deviceName: 'iPhone 13 Mini',
    osVersion: '15',
    className: 'compact supported iPhone',
    cameraPermissionDecision: 'deny',
  },
  {
    id: 'iphone-14-ios-16',
    deviceName: 'iPhone 14',
    osVersion: '16',
    className: 'standard notched iPhone',
    cameraPermissionDecision: 'allow',
  },
  {
    id: 'iphone-15-ios-17',
    deviceName: 'iPhone 15',
    osVersion: '17',
    className: 'standard Dynamic Island iPhone',
    cameraPermissionDecision: 'deny',
  },
  {
    id: 'iphone-16-pro-max-ios-18',
    deviceName: 'iPhone 16 Pro Max',
    osVersion: '18',
    className: 'large Pro Max iPhone',
    cameraPermissionDecision: 'allow',
  },
];
