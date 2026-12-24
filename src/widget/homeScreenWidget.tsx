/** Home screen widgets exist on Android only: see homeScreenWidget.android.tsx. */
export function registerHomeScreenWidget(): void {}

/** Redraws the widgets on the home screen; `check` also looks for new chapters. */
export async function updateHomeScreenWidget(_options: { check: boolean }): Promise<void> {}
