import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';
import { CameraManagerEngineFactory } from '../../../src/camera-manager/engine-factory';
import { Engine } from '../../../src/camera-manager/types';
import { StateWatcherSubscriptionInterface } from '../../../src/card-controller/hass/state-watcher';
import { cameraConfigSchema } from '../../../src/config/schema/cameras';
import { DeviceRegistryManager } from '../../../src/ha/registry/device';
import { DeviceCache } from '../../../src/ha/registry/device/types';
import { ResolvedMediaCache } from '../../../src/ha/resolved-media';
import { localize } from '../../../src/localize/localize';
import { EntityRegistryManagerMock } from '../../ha/registry/entity/mock';

const createFactory = (): CameraManagerEngineFactory =>
  new CameraManagerEngineFactory(
    new EntityRegistryManagerMock(),
    new DeviceRegistryManager(new DeviceCache()),
  );

describe('Vigil wiring regression guards', () => {
  it('engine_factory_still_creates_all_inherited_engines', async () => {
    for (const engineType of [
      Engine.Frigate,
      Engine.Generic,
      Engine.MotionEye,
      Engine.Reolink,
      Engine.TPLink,
    ]) {
      const engine = await createFactory().createEngine(engineType, {
        stateWatcher: mock<StateWatcherSubscriptionInterface>(),
        resolvedMediaCache: mock<ResolvedMediaCache>(),
      });
      expect(engine.getEngineType()).toBe(engineType);
    }
  });

  it('cameras_schema_still_parses_inherited_engine_configs_and_auto_default', () => {
    expect(cameraConfigSchema.parse({ engine: 'frigate' }).engine).toBe('frigate');
    expect(cameraConfigSchema.parse({}).engine).toBe('auto');
    expect(cameraConfigSchema.parse({ engine: 'vigil' }).engine).toBe('vigil');
  });

  it('localize_still_resolves_an_existing_inherited_key', () => {
    expect(localize('common.live')).toBe('Live');
  });

  it('inherited_live_providers_set_is_intact', () => {
    for (const liveProvider of [
      'go2rtc',
      'ha',
      'webrtc-card',
      'jsmpeg',
      'image',
    ]) {
      expect(cameraConfigSchema.parse({ live_provider: liveProvider }).live_provider).toBe(
        liveProvider,
      );
    }
  });
});
