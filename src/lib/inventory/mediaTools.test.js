import { describe, expect, it } from 'vitest';
import {
  MAX_PRODUCT_MEDIA,
  VIDEO_MAX_BYTES,
  checkPhotoFile,
  checkVideoFile,
  cropArea,
  fitWithin,
  formatBytes,
  formatSeconds,
  makeMainPhoto,
  mediaToFields,
  moveMedia,
  readProductMedia,
  rotatedSize,
} from './mediaTools';

const file = (type, size = 1000) => ({ type, size, name: 'x' });

describe('sizes and times', () => {
  it('formats bytes and seconds for people', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(300)).toBe('1 KB');
    expect(formatBytes(820 * 1024)).toBe('820 KB');
    expect(formatBytes(1.4 * 1024 * 1024)).toBe('1.4 MB');
    expect(formatBytes(25 * 1024 * 1024)).toBe('25 MB');
    expect(formatSeconds(7)).toBe('0:07');
    expect(formatSeconds(65)).toBe('1:05');
  });

  it('never makes a photo larger, and caps the long side', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(3000, 4000, 1200)).toEqual({ width: 900, height: 1200 });
  });

  it('swaps width and height for a quarter turn', () => {
    expect(rotatedSize(400, 300, 90)).toEqual({ width: 300, height: 400 });
    expect(rotatedSize(400, 300, 180)).toEqual({ width: 400, height: 300 });
    expect(rotatedSize(400, 300, 270)).toEqual({ width: 300, height: 400 });
  });
});

describe('cropArea', () => {
  it('keeps the whole photo for the original shape', () => {
    expect(cropArea({ width: 400, height: 300 })).toEqual({ x: 0, y: 0, width: 400, height: 300 });
  });

  it('centres a square and moves it with pan', () => {
    expect(cropArea({ width: 400, height: 300, ratio: 1 })).toEqual({ x: 50, y: 0, width: 300, height: 300 });
    expect(cropArea({ width: 400, height: 300, ratio: 1, panX: -1 })).toMatchObject({ x: 0 });
    expect(cropArea({ width: 400, height: 300, ratio: 1, panX: 1 })).toMatchObject({ x: 100 });
  });

  it('zooms in from the centre and stays inside the photo', () => {
    const area = cropArea({ width: 400, height: 400, ratio: 1, zoom: 2 });
    expect(area).toEqual({ x: 100, y: 100, width: 200, height: 200 });
    const corner = cropArea({ width: 400, height: 400, ratio: 1, zoom: 2, panX: 5, panY: -5 });
    expect(corner).toEqual({ x: 200, y: 0, width: 200, height: 200 });
  });

  it('makes a tall 3:4 crop from a wide photo', () => {
    expect(cropArea({ width: 1200, height: 800, ratio: 3 / 4 })).toEqual({ x: 300, y: 0, width: 600, height: 800 });
  });
});

describe('file checks', () => {
  it('accepts photos and turns away other files', () => {
    expect(checkPhotoFile(file('image/jpeg'))).toBe('');
    expect(checkPhotoFile(file('application/pdf'))).toBe('notMedia');
    expect(checkPhotoFile(file('image/png', 25 * 1024 * 1024))).toBe('photoTooBig');
  });

  it('checks a video by size, kept length and how many there are', () => {
    expect(checkVideoFile(file('video/mp4'), { keptSeconds: 20 })).toBe('');
    expect(checkVideoFile(file('image/png'))).toBe('notMedia');
    expect(checkVideoFile(file('video/mp4', VIDEO_MAX_BYTES + 1))).toBe('videoTooBig');
    expect(checkVideoFile(file('video/mp4'), { keptSeconds: 90 })).toBe('videoTooLong');
    expect(checkVideoFile(file('video/mp4'), { keptSeconds: 60 })).toBe('');
    expect(checkVideoFile(file('video/quicktime'), { videoCount: 2 })).toBe('tooManyVideos');
  });
});

describe('readProductMedia', () => {
  it('reads an old item with only imageUrl', () => {
    expect(readProductMedia({ imageUrl: 'old.jpg' })).toEqual([
      { type: 'image', url: 'old.jpg', posterUrl: null },
    ]);
    expect(readProductMedia({})).toEqual([]);
  });

  it('puts photos and videos in gallery order', () => {
    const media = readProductMedia({
      images: [{ url: 'a', sortOrder: 0 }, { url: 'b', sortOrder: 2 }],
      videos: [{ url: 'v', posterUrl: 'vp', sortOrder: 1 }],
    });
    expect(media.map((entry) => entry.url)).toEqual(['a', 'v', 'b']);
    expect(media[1]).toEqual({ type: 'video', url: 'v', posterUrl: 'vp' });
  });

  it('puts videos without an order after the photos', () => {
    const media = readProductMedia({ images: ['a', 'b'], videos: [{ url: 'v' }] });
    expect(media.map((entry) => entry.type)).toEqual(['image', 'image', 'video']);
  });

  it('drops repeats and keeps at most the limit', () => {
    const images = Array.from({ length: 10 }, (_, index) => ({ url: `p${index}`, sortOrder: index }));
    expect(readProductMedia({ images: [...images, { url: 'p0' }] })).toHaveLength(MAX_PRODUCT_MEDIA);
  });
});

describe('mediaToFields', () => {
  it('splits the list for the server and keeps the order', () => {
    const fields = mediaToFields([
      { type: 'image', url: 'a' },
      { type: 'video', url: 'v', posterUrl: '' },
      { type: 'image', url: 'b' },
    ]);
    expect(fields).toEqual({
      images: [{ url: 'a', sortOrder: 0 }, { url: 'b', sortOrder: 2 }],
      imageUrl: 'a',
      videos: [{ url: 'v', posterUrl: null, sortOrder: 1 }],
    });
  });

  it('round-trips with readProductMedia', () => {
    const media = [
      { type: 'video', url: 'v', posterUrl: 'vp' },
      { type: 'image', url: 'a', posterUrl: null },
      { type: 'image', url: 'b', posterUrl: null },
    ];
    expect(readProductMedia(mediaToFields(media))).toEqual(media);
  });

  it('sends no photo when there is none', () => {
    expect(mediaToFields([])).toEqual({ images: [], imageUrl: null, videos: [] });
  });

  it('keeps at most two videos', () => {
    const fields = mediaToFields([
      { type: 'video', url: '1' },
      { type: 'video', url: '2' },
      { type: 'video', url: '3' },
    ]);
    expect(fields.videos).toHaveLength(2);
  });
});

describe('moving media', () => {
  it('moves an entry and ignores moves past the ends', () => {
    expect(moveMedia(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveMedia(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });

  it('only makes a photo the main one', () => {
    const media = [{ type: 'image', url: 'a' }, { type: 'video', url: 'v' }, { type: 'image', url: 'b' }];
    expect(makeMainPhoto(media, 2).map((entry) => entry.url)).toEqual(['b', 'a', 'v']);
    expect(makeMainPhoto(media, 1)).toBe(media);
  });
});
