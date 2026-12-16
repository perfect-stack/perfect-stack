import {ChangeDetectorRef, Component, HostListener, Inject, Input, NgZone, OnDestroy, OnInit, Optional} from '@angular/core';
import {NavigationEnd, Router} from '@angular/router';
import {Subject, filter, takeUntil} from 'rxjs';
import {AuthenticationService} from '../authentication/authentication.service';
import {MetaMenuService} from '../meta/menu/meta-menu-service/meta-menu.service';
import {AuthorizationService} from '../authentication/authorization.service';
import {ActionType} from '../domain/meta.role';
import {Menu, MenuItem, MenuItemType, OpenIn} from '../domain/meta.menu';
import {NgxPerfectStackConfig, STACK_CONFIG} from '../ngx-perfect-stack-config';
import {ClientConfigService} from '../client/config/client-config.service';

const MOBILE_MENU_MEDIA_QUERY = '(max-width: 991.98px)';

@Component({
    selector: 'lib-menu-bar',
    templateUrl: './menu-bar.component.html',
    styleUrls: ['./menu-bar.component.css'],
    standalone: false
})
export class MenuBarComponent implements OnInit, OnDestroy {

  @Input()
  applicationTitle = 'Title';

  @Input()
  applicationTitleFont = 'Serif';

  @Input()
  applicationLogo: string;

  @Input()
  applicationLogoWidth: string;

  @Input()
  menuBarDividerColor: string;

  @Input()
  menuBarBackgroundColor: string;

  menuEnabled: any = {};
  menuOptionEnabled: any = {};
  currentEnvironment = (this.stackConfig.environment || 'dev').toLowerCase();

  isMobileView = false;
  isMobileMenuOpen = false;
  expandedMenuLabel: string | null = null;

  private mediaQueryList: MediaQueryList | null = null;
  private readonly destroy$ = new Subject<void>();

  private readonly onMediaQueryChange = (event: MediaQueryListEvent): void => {
    const applyChange = () => this.syncViewportMode(event.matches);
    if (this.ngZone) {
      this.ngZone.run(applyChange);
    } else {
      applyChange();
    }
  };

  constructor(@Inject(STACK_CONFIG)
              public readonly stackConfig: NgxPerfectStackConfig,
              public readonly authenticationService: AuthenticationService,
              public readonly authorizationService: AuthorizationService,
              public readonly metaMenuService: MetaMenuService,
              public readonly clientConfigService: ClientConfigService,
              public readonly router: Router,
              @Optional() private readonly ngZone?: NgZone,
              @Optional() private readonly changeDetectorRef?: ChangeDetectorRef) {
  }

  ngOnInit(): void {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQueryList = window.matchMedia(MOBILE_MENU_MEDIA_QUERY);
      this.isMobileView = this.mediaQueryList.matches;
      this.mediaQueryList.addEventListener('change', this.onMediaQueryChange);
    } else if (typeof window !== 'undefined') {
      this.isMobileView = window.innerWidth <= 991.98;
    }

    this.authenticationService.user$?.pipe(takeUntil(this.destroy$)).subscribe((user) => {
      // The first value through this handler can be null if it needs to be but that's ok.
      console.log('MenuBarComponent User updated: ', user);
      this.updateMenuEnabled();
    });

    this.clientConfigService.getEnvironment()?.pipe(takeUntil(this.destroy$)).subscribe((env) => {
      if (env) {
        this.currentEnvironment = env;
        this.updateMenuEnabled();
      }
    });

    this.metaMenuService.menuUpdated$?.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.updateMenuEnabled();
    });

    this.router.events?.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntil(this.destroy$),
    ).subscribe(() => {
      this.closeMobileMenu();
    });
  }

  ngOnDestroy(): void {
    if (this.mediaQueryList) {
      this.mediaQueryList.removeEventListener('change', this.onMediaQueryChange);
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.syncViewportMode();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.isMobileMenuOpen) {
      this.closeMobileMenu();
    }
  }

  toggleMobileMenu(): void {
    this.isMobileMenuOpen = !this.isMobileMenuOpen;
    if (this.isMobileMenuOpen) {
      this.syncExpandedMenuToActiveRoute();
    }
  }

  closeMobileMenu(): void {
    this.isMobileMenuOpen = false;
  }

  toggleAccordionMenu(menuLabel: string): void {
    // Single-open accordion: expanding one group closes any previously expanded group
    this.expandedMenuLabel = this.expandedMenuLabel === menuLabel ? null : menuLabel;
  }

  isMenuExpanded(menuLabel: string): boolean {
    return this.expandedMenuLabel === menuLabel;
  }

  private syncViewportMode(matches?: boolean): void {
    const nextIsMobile = matches !== undefined
      ? matches
      : this.mediaQueryList
        ? this.mediaQueryList.matches
        : (typeof window !== 'undefined' ? window.innerWidth <= 991.98 : false);

    if (this.isMobileView !== nextIsMobile) {
      this.isMobileView = nextIsMobile;
      if (!nextIsMobile) {
        this.closeMobileMenu();
      }
      this.changeDetectorRef?.markForCheck();
    }
  }

  private syncExpandedMenuToActiveRoute(): void {
    const currentUrl = (this.router?.url || '').split('#')[0];
    const menuList = this.metaMenuService.menu?.menuList || [];
    this.expandedMenuLabel = null;

    for (const nextMenu of menuList) {
      if (!this.menuEnabled[nextMenu.label]) {
        continue;
      }
      const visibleItems = this.getVisibleMenuItems(nextMenu);
      if (visibleItems.length <= 1) {
        continue;
      }
      const hasActiveChild = visibleItems.some((item) => {
        if (this.isSeparator(item) || !item.route) {
          return false;
        }
        return currentUrl === item.route || currentUrl.startsWith(`${item.route}/`) || currentUrl.startsWith(`${item.route}?`);
      });
      if (hasActiveChild) {
        this.expandedMenuLabel = nextMenu.label;
        return;
      }
    }
  }

  isMenuItemVisible(menuItem: MenuItem): boolean {
    if (!menuItem) {
      return false;
    }

    // Environment feature flag filter:
    // If no environments specified -> visible in all environments
    // If environments specified -> visible only in matching environment
    if (menuItem.environments && menuItem.environments.length > 0) {
      const activeEnv = (this.currentEnvironment || '').trim().toLowerCase();
      const match = menuItem.environments.some((env) => (env || '').trim().toLowerCase() === activeEnv);
      if (!match) {
        return false;
      }
    }

    return true;
  }

  isSeparator(menuItem: MenuItem | null | undefined): boolean {
    return menuItem?.type === MenuItemType.Separator;
  }

  getVisibleMenuItems(menu: Menu): MenuItem[] {
    if (!menu || !menu.items) {
      return [];
    }
    const envFiltered = menu.items.filter((item) => this.isMenuItemVisible(item));

    const cleaned: MenuItem[] = [];
    for (const item of envFiltered) {
      if (this.isSeparator(item)) {
        if (cleaned.length > 0 && !this.isSeparator(cleaned[cleaned.length - 1])) {
          cleaned.push(item);
        }
      } else {
        cleaned.push(item);
      }
    }
    while (cleaned.length > 0 && this.isSeparator(cleaned[cleaned.length - 1])) {
      cleaned.pop();
    }
    return cleaned;
  }

  updateMenuEnabled() {
    // sweep through the menus and check permissions for each. store this in a variable and only update it when the
    // user changes or environment changes
    const nextMenuEnabled: any = {};
    if (this.metaMenuService.menu && this.metaMenuService.menu.menuList) {
      for(const nextMenu of this.metaMenuService.menu.menuList) {
        const hasMenuPermission = this.authorizationService.checkPermission(ActionType.Menu, nextMenu.label);
        const visibleItems = this.getVisibleMenuItems(nextMenu);
        nextMenuEnabled[nextMenu.label] = hasMenuPermission && visibleItems.length > 0;
      }
    }

    this.menuEnabled = nextMenuEnabled;
  }

  showDefaultLoginButton() {
    return this.authenticationService.isLoggedIn || this.stackConfig.showMenuLoginBtn;
  }

  onMenuItemClick(menuItem: MenuItem, event: MouseEvent): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) {
      return;
    }

    event.preventDefault();
    this.closeMobileMenu();
    const openIn = menuItem.openIn || OpenIn.Current;
    const route = menuItem.route || '';

    switch (openIn) {
      case OpenIn.NewTab:
        window.open(route, '_blank');
        break;
      case OpenIn.NewWindow:
        window.open(route, '_blank', 'location=yes,height=700,width=1000,scrollbars=yes,status=yes');
        break;
      case OpenIn.Current:
      default:
        if (this.isExternalOrServerRoute(route)) {
          window.location.href = route;
        } else {
          this.router.navigateByUrl(route);
        }
        break;
    }
  }

  isInternalRoute(menuItem: MenuItem): boolean {
    const openIn = menuItem.openIn || OpenIn.Current;
    return openIn === OpenIn.Current && !this.isExternalOrServerRoute(menuItem.route);
  }

  isExternalOrServerRoute(route?: string): boolean {
    return !route || route === '/api' || route.startsWith('/api/') || route.startsWith('http://') || route.startsWith('https://');
  }
}
