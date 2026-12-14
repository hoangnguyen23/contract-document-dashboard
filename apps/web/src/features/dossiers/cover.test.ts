import { describe, expect, it } from 'vitest';
import { nextPath } from '@/App';
import { dossierLink } from './DossierCoverPage';

describe('opening a dossier from its QR code', () => {
  it('links to the dossier page on this site', () => {
    expect(dossierLink('abc', 'https://kho.example.vn')).toBe('https://kho.example.vn/dossiers/abc');
  });

  it('returns to the page that required sign-in, and only to our own pages', () => {
    expect(nextPath('?next=%2Fdossiers%2Fabc')).toBe('/dossiers/abc');
    expect(nextPath('?next=https%3A%2F%2Fevil.example')).toBe('/dashboard');
    expect(nextPath('?next=%2F%2Fevil.example')).toBe('/dashboard');
    expect(nextPath('?reason=idle')).toBe('/dashboard');
  });
});
