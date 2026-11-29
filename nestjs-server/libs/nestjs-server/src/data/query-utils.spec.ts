import { AttributeType, ComparisonOperator } from '../domain/meta.entity';
import {
  convertStringToAttributeType,
  getCriteriaValue,
} from './query-utils';

describe('query-utils', () => {
  describe('convertStringToAttributeType (DateTime)', () => {
    it('preserves UTC Z instant when converting to Pacific/Auckland NZDT (+13:00)', () => {
      const converted = convertStringToAttributeType(
        '2026-02-05T06:01:42Z',
        AttributeType.DateTime,
      );
      expect(converted).toBe('2026-02-05T19:01:42+13:00');
    });

    it('preserves UTC Z instant when converting to Pacific/Auckland NZST (+12:00)', () => {
      const converted = convertStringToAttributeType(
        '2026-07-02T08:05:09Z',
        AttributeType.DateTime,
      );
      expect(converted).toBe('2026-07-02T20:05:09+12:00');
    });

    it('preserves explicit +13:00 offset instant unchanged', () => {
      const converted = convertStringToAttributeType(
        '2026-11-02T08:05:09+13:00',
        AttributeType.DateTime,
      );
      expect(converted).toBe('2026-11-02T08:05:09+13:00');
    });

    it('interprets naive ISO DateTime strings in Pacific/Auckland', () => {
      const converted = convertStringToAttributeType(
        '2026-11-02T08:05:09',
        AttributeType.DateTime,
      );
      expect(converted).toBe('2026-11-02T08:05:09+13:00');
    });
  });

  describe('getCriteriaValue', () => {
    it('preserves UTC Z instant for DateTime criteria', () => {
      const value = getCriteriaValue({
        name: 'date_time',
        value: '2026-02-05T06:01:42Z',
        attributeType: AttributeType.DateTime,
        operator: ComparisonOperator.GreaterThanOrEqualTo,
      });
      expect(value).toBe('2026-02-05T19:01:42+13:00');
    });

    it('upgrades Date LessThanOrEqualTo criteria to 23:59:59 in Pacific/Auckland', () => {
      const value = getCriteriaValue({
        name: 'start_datetime',
        value: '2026-02-05',
        attributeType: AttributeType.Date,
        operator: ComparisonOperator.LessThanOrEqualTo,
      });
      expect(value).toBe('2026-02-05T23:59:59+13:00');
    });
  });
});
