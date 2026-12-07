/** Prepared restore for the next production version. It does not SSH, load an image, or measure the live service. */
export const RUNNING_COMMIT = 'a35fd50694b0acc6b2b4dae35642bd2aecdd6f10';
export const RUNNING_IMAGE = 'sha256:3adab62a5384b0416c4fa8cbfd1ffafd45925bfb2665f56e22d5077ed6aea085';
export const ROLLBACK_TAG = '6356c2b9478bc730523c72c98f6a9f53a164e825';
export const ROLLBACK_IMAGE = 'sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3';

export function planNextProductionRestore() {
  return Object.freeze({
    launch: false,
    deletesBackups: false,
    touchesUnstableSsd: false,
    loadsImage: false,
    measuresProductionRto: false,
    transaction_rpo: 'NOT_MEASURED',
    production_rto: 'NOT_MEASURED',
    satya: false,
    financialAuthority: false,
    liveTradingEnabled: false,
    successor: 'NOT_AUTHORIZED',
    running: Object.freeze({ commit: RUNNING_COMMIT, image: RUNNING_IMAGE }),
    rollback: Object.freeze({
      tag: ROLLBACK_TAG,
      image: ROLLBACK_IMAGE,
      command: `MIDAS_IMAGE_TAG=${ROLLBACK_TAG} docker compose --env-file /opt/purama/apps/midas/runtime/.env -f compose.yaml up -d --no-deps --no-build app watchdog live-worker analysis-worker`,
    }),
    preserved: Object.freeze([
      '/var/lib/docker.rollback-20261206T210858Z',
      '/var/lib/containerd.rollback-20261206T210858Z',
      '/srv/purama-data/docker-engine/20261206T200247Z-spare',
    ]),
  });
}
