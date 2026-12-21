/**
 * True 3D parallel-ray shadow projection onto the wall plane (z = 0).
 * Coordinate frame (buffer-normalized or pixel units):
 *   x: left → right
 *   y: top → bottom
 *   z: wall (0) → out into the room (+z)
 * A ray traveling toward the wall has slope ratios (slopeX, slopeY) = (-sx/sz, -sy/sz),
 * so p_wall = (x + z * slopeX, y + z * slopeY).
 */

export type Vec3 = readonly [number, number, number];

export type RaySlope = {
    /** Horizontal shadow shift per unit depth z (negative = sun from the right). */
    slopeX: number;
    /** Vertical shadow shift per unit depth z (positive = sun from above, casting down). */
    slopeY: number;
};

export type LeafBasis3D = {
    /** World-space origin (leaf attachment sinus). */
    ox: number;
    oy: number;
    oz: number;
    /** Forward axis along midrib (unit vector). */
    fx: number;
    fy: number;
    fz: number;
    /** Lateral axis across blade width (unit vector). */
    rx: number;
    ry: number;
    rz: number;
    /** Surface normal pointing outward from leaf face (unit vector). */
    nx: number;
    ny: number;
    nz: number;
};

/**
 * Convert solar/lunar azimuth & elevation angles (radians) into parallel ray slopes.
 * - `azimuth`: 0 = coming straight from the right, positive tilts slightly downward-left.
 * - `elevation`: angle above the room horizon in (0.06, 1.42); lower elevation → longer shadows.
 * - `wallAngle`: horizontal oblique angle from wall normal (positive = light from right side).
 */
export function raySlopeFromAngles(elevationRad: number, wallAngleRad: number): RaySlope {
    const elev = Math.max(0.06, Math.min(1.42, elevationRad));
    const cosE = Math.cos(elev);
    const sinE = Math.sin(elev);
    // Light arrives from +x (right), -y (above), +z (in front of wall)
    const dirX = -cosE * Math.sin(wallAngleRad);
    const dirY = sinE;
    const dirZ = -Math.max(0.18, cosE * Math.cos(wallAngleRad));
    return {
        slopeX: -dirX / dirZ,
        slopeY: -dirY / dirZ
    };
}

/**
 * Build an orthonormal 3D leaf frame starting from:
 * - `yaw`: in-plane pointing angle on the wall (0 = +x right, -π/2 = up, π = left)
 * - `pitch`: tilt toward/away from the wall (+ tilts tip outward toward +z, - nods toward wall)
 * - `roll`: twist around the midrib axis (gives authentic three-quarter foreshortening!)
 */
export function buildLeafBasis(
    ox: number,
    oy: number,
    oz: number,
    yaw: number,
    pitch: number,
    roll: number
): LeafBasis3D {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);

    // Local forward (midrib) after pitch then yaw
    const fx = cy * cp;
    const fy = sy * cp;
    const fz = sp;

    // Unrolled right axis lies parallel to the wall plane perpendicular to yaw
    const r0x = -sy;
    const r0y = cy;
    const r0z = 0;

    // Unrolled normal = forward × r0
    const n0x = -cy * sp;
    const n0y = -sy * sp;
    const n0z = cp;

    // Apply roll about forward axis
    const rx = r0x * cr + n0x * sr;
    const ry = r0y * cr + n0y * sr;
    const rz = r0z * cr + n0z * sr;

    const nx = n0x * cr - r0x * sr;
    const ny = n0y * cr - r0y * sr;
    const nz = n0z * cr - r0z * sr;

    return { ox, oy, oz, fx, fy, fz, rx, ry, rz, nx, ny, nz };
}

/** Project a 3D world point onto the wall plane z = 0 along parallel ray `ray`. */
export function projectPointToWall(
    x: number,
    y: number,
    z: number,
    ray: RaySlope
): [number, number] {
    return [x + z * ray.slopeX, y + z * ray.slopeY];
}

/**
 * Map a local leaf surface coordinate (u along midrib, v across width, w normal deflection)
 * through `basis` and project its shadow directly onto the wall plane z = 0.
 */
export function projectLeafLocal(
    basis: LeafBasis3D,
    u: number,
    v: number,
    w: number,
    scalePx: number,
    ray: RaySlope
): [number, number] {
    const su = u * scalePx;
    const sv = v * scalePx;
    const sw = w * scalePx;
    const wx = basis.ox + basis.fx * su + basis.rx * sv + basis.nx * sw;
    const wy = basis.oy + basis.fy * su + basis.ry * sv + basis.ny * sw;
    const wz = basis.oz + basis.fz * su + basis.rz * sv + basis.nz * sw;
    return [wx + wz * ray.slopeX, wy + wz * ray.slopeY];
}
