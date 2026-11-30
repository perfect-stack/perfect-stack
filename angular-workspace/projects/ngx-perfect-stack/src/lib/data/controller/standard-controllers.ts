import {InjectionToken} from '@angular/core';

export interface StandardControllers {
  controllers: string[];
}

export const STANDARD_CONTROLLERS = new InjectionToken<StandardControllers>('STANDARD_CONTROLLERS');

export const standardControllers: StandardControllers = {
  controllers: [
    'SearchController'
  ]
}
