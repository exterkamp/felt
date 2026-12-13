import { describe, expect, it } from 'vitest';
import { artHash, imageAssetKey, suitArtKey, suitArtSource, suitAssetKey } from './card-art.js';
import { faceArtKey, resolveStyle } from './card-sheets.js';

describe('suit art sources', () => {
  it('reads a file name, a URL, a data: URL and a character', () => {
    expect(suitArtSource('spade')).toEqual({ kind: 'file', value: 'spade' });
    expect(suitArtSource('/art/star.svg')).toEqual({ kind: 'url', value: '/art/star.svg' });
    expect(suitArtSource('data:image/png;base64,AAAA')).toEqual({ kind: 'url', value: 'data:image/png;base64,AAAA' });
    expect(suitArtSource('text:★')).toEqual({ kind: 'text', value: '★' });
  });

  it("keeps the package's files under the suit's own key, and the rest named by their source", () => {
    expect(suitArtKey('spades', 'spade')).toBe(suitAssetKey('spades'));
    expect(suitArtKey('star', undefined)).toBe(suitAssetKey('star'));
    const a = suitArtKey('star', 'text:★');
    const b = suitArtKey('star', 'text:✦');
    expect(a).not.toBe(b);
    expect(a.startsWith('suit:star@')).toBe(true);
  });
});

describe('artHash', () => {
  it('is short and stable, and tells long strings apart', () => {
    const big = `data:image/png;base64,${'A'.repeat(50_000)}`;
    expect(artHash(big)).toBe(artHash(big));
    expect(artHash(big).length).toBeLessThan(16);
    expect(artHash(`${big}B`)).not.toBe(artHash(big));
    expect(imageAssetKey(big)).toBe(`image:${artHash(big)}`);
  });
});

describe('resolveStyle with custom art', () => {
  it('carries faceArt and backArt through, defaulting to none', () => {
    const plain = resolveStyle({}, 2);
    expect(plain.faceArt).toEqual({});
    expect(plain.backArt).toBeUndefined();
    const faces = { [faceArtKey('red', 'joker')]: { kind: 'joker' as const } };
    const custom = resolveStyle({ faceArt: faces, backArt: 'data:image/png;base64,AAAA' }, 2);
    expect(custom.faceArt).toBe(faces);
    expect(custom.backArt).toBe('data:image/png;base64,AAAA');
  });

  it('names faces by suit and rank', () => {
    expect(faceArtKey('hearts', 'Q')).toBe('hearts|Q');
  });
});
