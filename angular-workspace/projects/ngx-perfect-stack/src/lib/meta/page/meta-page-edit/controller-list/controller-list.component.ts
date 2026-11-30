import {Component, Injector, Input, OnInit} from '@angular/core';
import {Controller} from '../../../../domain/meta.page';
import {PropertySheetService} from '../../../../template/property-sheet/property-sheet.service';
import {CONTROLLER_LIST, NgxPerfectControllerList} from '../../../../ngx-perfect-stack-controller-list';
import {STANDARD_CONTROLLERS, StandardControllers} from '../../../../data/controller/standard-controllers';

@Component({
    selector: 'lib-controller-list',
    templateUrl: './controller-list.component.html',
    styleUrls: ['./controller-list.component.css'],
    standalone: false
})
export class ControllerListComponent implements OnInit {

  @Input()
  controllers: Controller[] = [];

  private controllerList: string[] | null = null;

  constructor(protected readonly propertySheetService: PropertySheetService,
              protected readonly injector: Injector) { }

  ngOnInit(): void {
    this.getControllerList();
  }

  getControllerList(): string[] {
    if (!this.controllerList) {
      const controllerList = this.injector.get<NgxPerfectControllerList | null>(CONTROLLER_LIST, null);
      const standardControllers = this.injector.get<StandardControllers | null>(STANDARD_CONTROLLERS, null);

      this.controllerList = [
        ...(controllerList?.controllers ?? []),
        ...(standardControllers?.controllers ?? []),
      ];
    }
    return this.controllerList;
  }

  onAddController() {
    console.log(`Add Controller`);
    this.controllers.push({
      name: 'ControllerName',
      class: 'Class',
    });
  }

  onDelete(i: number) {
    console.log(`Delete controller`);
    this.controllers?.splice(i, 1);
  }

  onSettings(controller: Controller) {
    console.log(`Edit Settings for controller`);
    const controllerClass = controller.class ? this.injector.get<any>(controller.class as any, null) : null;
    if (controllerClass) {
      const propertyList = controllerClass.propertyList;
      this.propertySheetService.editWithPropertyList(controller.name, controller, propertyList);
    } else {
      console.warn(`No provider found for controller class "${controller.class}"`);
    }
  }
}
