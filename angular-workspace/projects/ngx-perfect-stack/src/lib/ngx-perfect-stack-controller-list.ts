import {InjectionToken} from '@angular/core';

export interface NgxPerfectControllerList {
  controllers: string[];
}

export const CONTROLLER_LIST = new InjectionToken<NgxPerfectControllerList>('NgxPerfectControllerList');
