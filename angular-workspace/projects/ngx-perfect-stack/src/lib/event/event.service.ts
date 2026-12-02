import {Injectable} from '@angular/core';
import {CompletionResult, PageListener} from './page-listener';
import {FormContext} from '../data/data-edit/form-service/form.service';
import {ParamMap} from '@angular/router';
import {MetaAttribute} from '../domain/meta.entity';
import {PerfectStackEventListener} from './perfect-stack-event-listener';
import {UntypedFormGroup} from '@angular/forms';
import {ActionListener} from './action-listener';
import {SaveResponse} from '../data/data-service/save.response';

enum ListenerType {
  ActionListener = 'ActionListener',
  PageListener = 'PageListener'
}

@Injectable({
  providedIn: 'root'
})
export class EventService {

  listenerMap = new Map<ListenerType, Map<string, PerfectStackEventListener[]>>();

  constructor() { }

  getListenerList(listenerType: ListenerType, name: string): PerfectStackEventListener[] {
    if(!listenerType) {
      throw new Error(`ListenerType must be supplied but is ${JSON.stringify(listenerType)}`);
    }

    if(!name) {
      throw new Error(`Name must be supplied but is ${JSON.stringify(name)}`);
    }

    let listenerMap = this.listenerMap.get(listenerType);
    if(!listenerMap) {
      listenerMap = new Map<string, PerfectStackEventListener[]>();
      this.listenerMap.set(listenerType, listenerMap);
    }

    let listenerList = listenerMap.get(name);
    if(!listenerList) {
      listenerList = [];
      listenerMap.set(name, listenerList);
    }

    return listenerList;
  }

  addPageListener(pageListener: PageListener, pageName: string ) {
    // TODO: check if exists already?
    this.getListenerList(ListenerType.PageListener, pageName).push(pageListener);
  }

  addActionListener(actionListener: ActionListener, pageName: string, channel: string) {
    // TODO: need to do more with the channel idea
    this.getListenerList(ListenerType.ActionListener, pageName).push(actionListener);
  }

  dispatchOnPageLoad(pageName: string, ctx: FormContext, params: ParamMap, queryParams: ParamMap): void {
    console.log(`Dispatch onPageLoad to page listeners: ${pageName}`);
    const listenerList = this.getListenerList(ListenerType.PageListener, pageName);
    for(const listener of listenerList) {
      const pageListener = listener as PageListener;
      pageListener.onPageLoad(ctx, params, queryParams);
    }
  }

  dispatchOnAction(pageName: string, channel: string, ctx: FormContext, action: string, data?: any): void {
    const listenerList = this.getListenerList(ListenerType.PageListener, pageName);
    console.log(`Dispatch onAction(${action}) to PAGE listeners: ${pageName} on channel: ${channel} to listeners:`, listenerList);
    for(const listener of listenerList) {
      const pageListener = listener as PageListener;
      pageListener.onAction(ctx, channel, action, data);
    }

    const listenerList2 = this.getListenerList(ListenerType.ActionListener, pageName);
    console.log(`Dispatch onAction(${action}) to ACTION listeners: ${pageName} on channel: ${channel} to listeners:`, listenerList2);
    for(const listener of listenerList2) {
      const actionListener = listener as ActionListener;
      actionListener.onAction(ctx, channel, action, data);
    }
  }

  dispatchOnManyToOneItemSelected(pageName: string, formGroup: UntypedFormGroup, attribute: MetaAttribute, itemSelected: any): void {
    console.log(`Dispatch event , {emitEvent: false} to meta page listeners: ${pageName}`);
    const listenerList = this.getListenerList(ListenerType.PageListener, pageName);
    for(const listener of listenerList) {
      const pageListener = listener as PageListener;
      pageListener.onManyToOneItemSelected(formGroup, attribute, itemSelected);
    }
  }

  async dispatchOnBeforeSave(pageName: string, ctx?: FormContext): Promise<boolean> {
    const resolvedPageName = pageName || ctx?.metaPage?.name;
    const resolvedCtx = ctx || (typeof pageName !== 'string' ? (pageName as unknown as FormContext) : undefined);
    if (!resolvedPageName || !resolvedCtx) {
      return true;
    }
    const listenerList = this.getListenerList(ListenerType.PageListener, resolvedPageName);
    for (const listener of listenerList) {
      const pageListener = listener as PageListener;
      if (typeof pageListener.onBeforeSave === 'function') {
        const result = pageListener.onBeforeSave(resolvedCtx);
        if (result === false) {
          return false;
        }
        if (result instanceof Promise) {
          const resolved = await result;
          if (resolved === false) {
            return false;
          }
        } else if (result && typeof (result as any).subscribe === 'function') {
          const resolved = await new Promise<boolean>((resolve, reject) => {
            (result as any).subscribe({
              next: (v: boolean) => resolve(v !== false),
              error: (err: any) => reject(err),
            });
          });
          if (!resolved) {
            return false;
          }
        }
      }
    }
    return true;
  }

  dispatchOnAfterSave(ctx: FormContext): void {

  }

  dispatchOnCompletion(pageName: string, ctx: FormContext, saveResponse: SaveResponse | null): string {
    console.log(`Dispatch event , {emitEvent: false} to meta page listeners: ${pageName}`);
    let completionResult: string = CompletionResult.Continue;
    const listenerList = this.getListenerList(ListenerType.PageListener, pageName);
    for(const listener of listenerList) {
      const pageListener = listener as PageListener;
      const pageResult = pageListener.onCompletion(ctx, saveResponse);
      completionResult = pageResult > completionResult ? pageResult : completionResult;
    }
    return completionResult;
  }
}
