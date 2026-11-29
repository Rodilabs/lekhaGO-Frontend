import { describe, expect, it } from 'vitest';
import { classifyPullGesture } from './PullToRefresh.jsx';

describe('classifyPullGesture', () => {
  it('waits until the finger has moved far enough to tell', () => {
    expect(classifyPullGesture(0, 4)).toBe('wait');
    expect(classifyPullGesture(3, -6)).toBe('wait');
  });

  it('treats a small downward wobble followed by an upward swipe as a scroll', () => {
    expect(classifyPullGesture(0, -24)).toBe('scroll');
  });

  it('treats a clear downward drag as a pull', () => {
    expect(classifyPullGesture(2, 30)).toBe('pull');
  });

  it('treats sideways or diagonal drags as a scroll', () => {
    expect(classifyPullGesture(30, 5)).toBe('scroll');
    expect(classifyPullGesture(20, 24)).toBe('scroll');
  });
});
