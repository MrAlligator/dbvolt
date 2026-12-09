import type { DbVoltApi } from '../shared/types';

declare global {
  interface Window {
    dbvolt: DbVoltApi;
  }
}
