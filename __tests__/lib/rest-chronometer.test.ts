import { requireOptionalNativeModule } from 'expo-modules-core';
import { showRestChronometer, hideRestChronometer } from '../../lib/notifications/rest-chronometer';

/**
 * The chronometer notification lives behind a local Android-only Expo module.
 * The wrapper must forward calls when the module exists and degrade to a
 * silent no-op everywhere the module is absent (iOS, Expo Go, web, jest).
 */

jest.mock('expo-modules-core', () => ({
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: jest.fn(),
}));

const mockedRequire = requireOptionalNativeModule as jest.Mock;

describe('rest-chronometer wrapper', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('forwards show() to the native module with the exact arguments', () => {
    const nativeModule = { show: jest.fn(), hide: jest.fn() };
    mockedRequire.mockReturnValue(nativeModule);

    showRestChronometer(1_800_000_000_000, 'DESCANSO', 'Hora de continuar');

    expect(mockedRequire).toHaveBeenCalledWith('RestChronometer');
    expect(nativeModule.show).toHaveBeenCalledWith(
      1_800_000_000_000,
      'DESCANSO',
      'Hora de continuar'
    );
  });

  it('forwards hide() to the native module', () => {
    const nativeModule = { show: jest.fn(), hide: jest.fn() };
    mockedRequire.mockReturnValue(nativeModule);

    hideRestChronometer();

    expect(mockedRequire).toHaveBeenCalledWith('RestChronometer');
    expect(nativeModule.hide).toHaveBeenCalledTimes(1);
  });

  it('is a silent no-op when the native module is absent', () => {
    mockedRequire.mockReturnValue(null);

    expect(() => showRestChronometer(123, 'title', 'body')).not.toThrow();
    expect(() => hideRestChronometer()).not.toThrow();
  });

  it('is a silent no-op when module resolution throws', () => {
    mockedRequire.mockImplementation(() => {
      throw new Error('Cannot find native module');
    });

    expect(() => showRestChronometer(123, 'title', 'body')).not.toThrow();
    expect(() => hideRestChronometer()).not.toThrow();
  });
});
