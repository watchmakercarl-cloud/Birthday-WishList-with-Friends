import { describe, expect, test } from 'vitest';
import { daysSince, daysUntil, nextDateLabel, type Birthday } from './birthdays';
import { cleanLink, fromShare, shopName } from './links';
import { DEFAULT_COLOR, GROUP_COLORS, readableOnBlack } from './color';

const b = (birth_month: number, birth_day: number, leap_day_on: Birthday['leap_day_on'] = 'feb28') =>
  ({ birth_month, birth_day, leap_day_on });

describe('birthdays', () => {
  test('today, tomorrow, yesterday and across new year', () => {
    const today = new Date(2026, 11, 26, 23, 30);
    expect(daysUntil(b(12, 26), today)).toBe(0);
    expect(daysUntil(b(12, 27), today)).toBe(1);
    expect(daysUntil(b(12, 25), today)).toBe(364);
    expect(daysUntil(b(1, 1), today)).toBe(6);
    expect(daysSince(b(12, 25), today)).toBe(1);
    expect(daysSince(b(12, 27), today)).toBe(364);
  });
  test('February 29 in ordinary years follows the chosen day', () => {
    const today = new Date(2027, 1, 20);
    expect(nextDateLabel(b(2, 29), today)).toContain('February 28');
    expect(nextDateLabel(b(2, 29, 'mar1'), today)).toContain('March 1');
    expect(daysUntil(b(2, 29), new Date(2027, 2, 1))).toBe(365);
  });
  test('February 29 in leap years is the real day', () => {
    expect(daysUntil(b(2, 29), new Date(2028, 1, 28))).toBe(1);
    expect(daysUntil(b(2, 29, 'mar1'), new Date(2028, 1, 29))).toBe(0);
  });
  test('daylight saving changes do not shift the count', () => {
    expect(daysUntil(b(4, 1), new Date(2027, 2, 1))).toBe(31);
  });
});

describe('links', () => {
  test('accepts pasted links in the forms people use', () => {
    expect(cleanLink('amazon.com/dp/B01')).toBe('https://amazon.com/dp/B01');
    expect(cleanLink('Look! https://a.co/d/xyz')).toBe('https://a.co/d/xyz');
    expect(cleanLink('http://shop.example.co.uk/a?b=c')).toBe('http://shop.example.co.uk/a?b=c');
  });
  test('rejects anything that is not a web link', () => {
    for (const bad of ['', 'a teapot', 'javascript:alert(1)', 'teapot', 'mailto:a@b.co', 'https://x:y@shop.com']) {
      expect(cleanLink(bad)).toBeNull();
    }
  });
  test('names shops', () => {
    expect(shopName('https://www.amazon.co.uk/x')).toBe('Amazon');
    expect(shopName('https://a.co/x')).toBe('Amazon');
    expect(shopName('https://www.google.com/shopping/product/1')).toBe('Google Shopping');
    expect(shopName('https://www.notamazon.com/x')).toBe('notamazon.com');
  });
  test('reads Android shares', () => {
    expect(fromShare(new URLSearchParams({ text: 'Blue teapot https://a.co/d/1' })))
      .toEqual({ url: 'https://a.co/d/1', title: 'Blue teapot' });
  });
});

test('group colors stay readable on black', () => {
  expect(readableOnBlack('#00f0ff')).toBe('#00f0ff');
  expect(readableOnBlack(DEFAULT_COLOR)).toBe(DEFAULT_COLOR);
  for (const { value } of GROUP_COLORS) if (value) expect(readableOnBlack(value)).toBe(value);
  expect(readableOnBlack('#000080')).not.toBe('#000080');
  expect(readableOnBlack('#000000')).toMatch(/^#([0-9a-f]{2})\1\1$/);
});
