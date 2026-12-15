import {ChangeDetectorRef, Component, Inject, Input, OnDestroy, OnInit, ViewEncapsulation} from '@angular/core';
import {ControlValueAccessor, NgControl} from '@angular/forms';
import {NgbDate, NgbInputDatepicker} from '@ng-bootstrap/ng-bootstrap';
import {NgxPerfectStackConfig, STACK_CONFIG} from '../../../../../ngx-perfect-stack-config';
import {
  DateTimeFormatter,
  Instant,
  LocalDate,
  ZonedDateTime,
  ZoneId
} from '@js-joda/core';

// This next import may appear to be grey and unused, but it is important because it imports the right language/words for
// when date time formats use text days and months and not just numerical values
import {Locale} from '@js-joda/locale_en';
import '@js-joda/timezone';
import {MetaAttribute} from '../../../../../domain/meta.entity';
import {ValidationResult} from '../../../../../domain/meta.rule';
import {Subscription} from 'rxjs';
import {FormControlWithAttribute} from '../../../../data-edit/form-service/form.service';
import {TimeService} from '../../../../../utils/time/time.service';

@Component({
    selector: 'app-date-picker-control',
    templateUrl: './date-picker-control.component.html',
    styleUrls: ['./date-picker-control.component.css'],
    encapsulation: ViewEncapsulation.None,
    standalone: false
})
export class DatePickerControlComponent implements OnInit, OnDestroy, ControlValueAccessor {

  @Input()
  mode: string | null;

  @Input()
  attribute: MetaAttribute;

  @Input()
  idSuffix?: string | null;

  @Input()
  includesTimeValue = false;

  @Input()
  parentDisplaysError = false;

  @Input()
  disabled = false;

  dateModel: string | null;

  subscription: Subscription | undefined;

  internalFormModel: string;

  constructor(@Inject(STACK_CONFIG)
              protected readonly stackConfig: NgxPerfectStackConfig,
              protected readonly timeService: TimeService,
              protected readonly cdr: ChangeDetectorRef,
              public ngControl: NgControl) {
    ngControl.valueAccessor = this;
  }


  ngOnInit(): void {


    this.subscription = this.ngControl.valueChanges?.subscribe((nextValue: any) => {
      console.log('DATE valueChange', nextValue);
      this.writeValue(nextValue);
    });
  }

  get isReadOnly() {
    return this.mode === 'view' ? true : null;
  }

  get componentId(): string {
    return this.attribute?.name ? (this.idSuffix ? `${this.attribute.name}-${this.idSuffix}` : this.attribute.name) : '';
  }

  get placeholder() {
    return this.isReadOnly ? '—' : this.stackConfig.dateFormat.toLowerCase();
  }

  toggle(datePicker: NgbInputDatepicker) {
    if(!this.isReadOnly) {
      datePicker.toggle();
    }
  }

  onDateSelect(date: NgbDate) {
    console.log(`onDateSelect(): ${JSON.stringify(date)}`);
    console.log(` - currentValue = ${this.ngControl.value}`);
    console.log(` - internalFormModel = ${this.internalFormModel}`);

    if(this.includesTimeValue) {
      const formValue = this.internalFormModel;
      const newFormValue = this.timeService.mergeDate(formValue, LocalDate.of(date.year, date.month, date.day));
      console.log(` - newFormValue = ${newFormValue}`);
      this.onChange(newFormValue);
    }
    else {
      const localDate = LocalDate.of(date.year, date.month, date.day);
      const dateFormat = DateTimeFormatter.ofPattern('yyyy-MM-dd'); // This is always this format because it's a database value
      const newFormValue = dateFormat.format(localDate);
      console.log(` - newFormValue = ${newFormValue}`);
      this.onChange(newFormValue);
    }
  }

  writeValue(value: any): void {
    console.log(`@@@-D ${this.attribute?.name} writeValue() "${value}"`)
    this.internalFormModel = value;
    this.dateModel = this.resolveDateModel(value);
    this.cdr.markForCheck();
  }

  private resolveDateModel(value: any): string | null {
    const nzZone = ZoneId.of('Pacific/Auckland');
    const controlFormat = DateTimeFormatter.ofPattern('yyyy-MM-dd');

    if (value instanceof Date) {
      return Number.isNaN(value.getTime())
        ? null
        : controlFormat.format(Instant.ofEpochMilli(value.getTime()).atZone(nzZone));
    }

    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) {
        return null;
      }
      if (trimmed.length > 10) {
        try {
          let iso = trimmed.replace(' ', 'T');
          if (!/(Z|[+-]\d{2}(?::?\d{2})?|\[.+\])$/.test(iso)) {
            iso += 'Z';
          } else {
            iso = iso.replace(/([T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)([+-]\d{2})$/, '$1$2:00');
          }
          const zonedDateTime = ZonedDateTime.parse(iso).withZoneSameInstant(nzZone);
          const formatted = controlFormat.format(zonedDateTime);
          console.log(`dateModel = ${formatted}`);
          return formatted;
        }
        catch (e) {
          return null;
        }
      }
      return trimmed;
    }

    return null;
  }

  onChange: any = () => {}
  onTouch: any = () => {}

  registerOnChange(fn: any): void {
    this.onChange = fn
  }

  registerOnTouched(fn: any): void {
    this.onTouch = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
  }

  get formControl(): FormControlWithAttribute | null {
    return this.ngControl.control instanceof FormControlWithAttribute ? this.ngControl.control : null;
  }

  get touched(): boolean {
    return this.formControl ? this.formControl.touchedSignal() : (this.ngControl.control?.touched ?? false);
  }

  hasErrors() {
    return this.formControl ? this.formControl.hasErrorsSignal() : (this.ngControl.errors !== null);
  }

  get validationResult() {
    return (this.formControl ? this.formControl.errorsSignal() : this.ngControl.errors) as ValidationResult;
  }

  ngOnDestroy(): void {
    if(this.subscription) {
      this.subscription.unsubscribe();
    }
  }
}
