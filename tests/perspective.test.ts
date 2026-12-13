import { describe, expect, it } from 'vitest';
import {
  Quad,
  projectQuadUv,
  quadHomography,
  unprojectQuadPoint,
} from '../src/core/perspective';

describe('perspective quad homography', () => {
  const perspectiveQuad: Quad = [
    { x: 0, y: 0 },
    { x: 100, y: 10 },
    { x: 90, y: 90 },
    { x: 10, y: 80 },
  ];

  it('projects and unprojects all 4 corners within 1e-3 error', () => {
    const corners: Array<{ u: number; v: number; expected: { x: number; y: number } }> = [
      { u: 0, v: 0, expected: perspectiveQuad[0] },
      { u: 1, v: 0, expected: perspectiveQuad[1] },
      { u: 1, v: 1, expected: perspectiveQuad[2] },
      { u: 0, v: 1, expected: perspectiveQuad[3] },
    ];

    for (const { u, v, expected } of corners) {
      const projected = projectQuadUv(perspectiveQuad, u, v);
      expect(projected).not.toBeNull();
      expect(Math.abs(projected!.x - expected.x)).toBeLessThan(1e-3);
      expect(Math.abs(projected!.y - expected.y)).toBeLessThan(1e-3);

      const unprojected = unprojectQuadPoint(perspectiveQuad, projected!.x, projected!.y);
      expect(unprojected).not.toBeNull();
      expect(Math.abs(unprojected!.u - u)).toBeLessThan(1e-3);
      expect(Math.abs(unprojected!.v - v)).toBeLessThan(1e-3);
    }
  });

  it('round-trips the center point (0.5, 0.5) within 1e-3 error', () => {
    const center = projectQuadUv(perspectiveQuad, 0.5, 0.5);
    expect(center).not.toBeNull();

    const roundTrip = unprojectQuadPoint(perspectiveQuad, center!.x, center!.y);
    expect(roundTrip).not.toBeNull();
    expect(Math.abs(roundTrip!.u - 0.5)).toBeLessThan(1e-3);
    expect(Math.abs(roundTrip!.v - 0.5)).toBeLessThan(1e-3);
  });

  it('handles parallelogram / rhombus without returning NaN', () => {
    const rhombus: Quad = [
      { x: 50, y: 0 },
      { x: 100, y: 40 },
      { x: 50, y: 80 },
      { x: 0, y: 40 },
    ];

    const H = quadHomography(rhombus);
    expect(H).not.toBeNull();
    expect(H!.every((n) => Number.isFinite(n))).toBe(true);

    const mid = projectQuadUv(rhombus, 0.5, 0.5);
    expect(mid).not.toBeNull();
    expect(Number.isNaN(mid!.x)).toBe(false);
    expect(Number.isNaN(mid!.y)).toBe(false);
    expect(Math.abs(mid!.x - 50)).toBeLessThan(1e-3);
    expect(Math.abs(mid!.y - 40)).toBeLessThan(1e-3);

    const back = unprojectQuadPoint(rhombus, mid!.x, mid!.y);
    expect(back).not.toBeNull();
    expect(Math.abs(back!.u - 0.5)).toBeLessThan(1e-3);
    expect(Math.abs(back!.v - 0.5)).toBeLessThan(1e-3);
  });

  it('returns null when quad is degenerate / singular', () => {
    const collinearQuad: Quad = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 20 },
      { x: 30, y: 30 },
    ];
    expect(quadHomography(collinearQuad)).toBeNull();
    expect(unprojectQuadPoint(collinearQuad, 15, 15)).toBeNull();

    const collapsedQuad: Quad = [
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ];
    expect(quadHomography(collapsedQuad)).toBeNull();
    expect(unprojectQuadPoint(collapsedQuad, 5, 5)).toBeNull();
  });
});
