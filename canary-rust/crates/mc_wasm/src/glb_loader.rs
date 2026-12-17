//! Zero-dependency Pure-Rust binary glTF 2.0 (`.glb`) parser & articulated pivot animator.
//!
//! Loads all 26 sculpted Blender `.glb` Minecraft mobs & world props from `/assets/models/minecraft/*.glb`
//! directly inside WebAssembly memory, preserving exact `POSITION`, `NORMAL`, `COLOR_0`, material
//! `baseColorFactor`, `roughnessFactor`, `emissiveFactor`, and named pivot nodes (`HeadPivot`, `Leg0..3`, `Arm0..1`).

use std::collections::HashMap;

/// Articulation role parsed from Blender glTF node names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PartRole {
    Body,
    Head,
    LegEven,
    LegOdd,
    ArmEven,
    ArmOdd,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct GlbVertex {
    pub(crate) pos: [f32; 3],
    pub(crate) norm: [f32; 3],
    pub(crate) color: [f32; 3],
    pub(crate) emissive: f32,
    pub(crate) roughness: f32,
}

#[derive(Debug, Clone)]
pub(crate) struct GlbPart {
    pub(crate) role: PartRole,
    pub(crate) pivot: [f32; 3],
    /// Triangle soup (every 3 entries = 1 triangle), stored in local space relative to `pivot`.
    pub(crate) verts: Vec<GlbVertex>,
}

#[derive(Debug, Clone)]
pub(crate) struct ParsedGlbModel {
    pub(crate) parts: Vec<GlbPart>,
    pub(crate) min_y: f32,
    pub(crate) height: f32,
    pub(crate) triangle_count: u32,
}

impl ParsedGlbModel {
    /// Emits an animated, world-placed instance of this `.glb` model straight into the Rust GPU buffer.
    /// Vertex stride: 13 f32 `[x, y, z, nx, ny, nz, u, v, r, g, b, ao, mat_id]`.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn emit_instance(
        &self,
        out: &mut Vec<f32>,
        wx: f32,
        wy: f32,
        wz: f32,
        yaw: f32,
        anim_phase: f32,
        target_height: f32,
        is_prop: bool,
    ) {
        if self.height <= 1e-4 {
            return;
        }
        let scale = target_height / self.height;
        let cy = yaw.cos();
        let sy = yaw.sin();
        let swing = if is_prop { 0.0 } else { anim_phase.sin() * 0.42 };
        let head_pitch = if is_prop { 0.0 } else { (anim_phase * 0.5).sin() * 0.08 };

        for part in &self.parts {
            let rx = match part.role {
                PartRole::LegEven => swing,
                PartRole::LegOdd => -swing,
                PartRole::ArmEven => -swing * 0.75,
                PartRole::ArmOdd => swing * 0.75,
                PartRole::Head => head_pitch,
                PartRole::Body => 0.0,
            };
            let crx = rx.cos();
            let srx = rx.sin();
            let [px, py, pz] = part.pivot;

            for v in &part.verts {
                // Local X-axis limb rotation around pivot
                let lx = v.pos[0];
                let ly = v.pos[1] * crx - v.pos[2] * srx;
                let lz = v.pos[1] * srx + v.pos[2] * crx;

                let n_lx = v.norm[0];
                let n_ly = v.norm[1] * crx - v.norm[2] * srx;
                let n_lz = v.norm[1] * srx + v.norm[2] * crx;

                // Model space normalized so feet sit at y = 0
                let mx = (px + lx) * scale;
                let my = (py + ly - self.min_y) * scale;
                let mz = (pz + lz) * scale;

                // World space rotated by entity yaw
                let gx = wx + mx * cy + mz * sy;
                let gy = wy + my;
                let gz = wz - mx * sy + mz * cy;

                let gnx = n_lx * cy + n_lz * sy;
                let gny = n_ly;
                let gnz = -n_lx * sy + n_lz * cy;

                let mat_id = if v.emissive > 0.2 { 4.0 } else { 3.0 };
                out.extend_from_slice(&[
                    gx,
                    gy,
                    gz,
                    gnx,
                    gny,
                    gnz,
                    v.roughness,
                    v.emissive,
                    v.color[0],
                    v.color[1],
                    v.color[2],
                    1.0,
                    mat_id,
                ]);
            }
        }
    }
}

/// Parses a binary `.glb` (glTF 2.0) payload directly into articulated `ParsedGlbModel` geometry.
pub(crate) fn parse_glb(bytes: &[u8]) -> Option<ParsedGlbModel> {
    if bytes.len() < 20 {
        return None;
    }
    if &bytes[0..4] != b"glTF" {
        return None;
    }
    let version = read_u32_le(bytes, 4)?;
    if version != 2 {
        return None;
    }

    let mut offset = 12usize;
    let mut json_slice: Option<&[u8]> = None;
    let mut bin_slice: Option<&[u8]> = None;

    while offset + 8 <= bytes.len() {
        let chunk_len = read_u32_le(bytes, offset)? as usize;
        let chunk_type = read_u32_le(bytes, offset + 4)?;
        let start = offset + 8;
        let end = start.checked_add(chunk_len)?;
        if end > bytes.len() {
            break;
        }
        if chunk_type == 0x4E4F_534A {
            // "JSON"
            json_slice = Some(&bytes[start..end]);
        } else if chunk_type == 0x004E_4942 {
            // "BIN\0"
            bin_slice = Some(&bytes[start..end]);
        }
        offset = end;
    }

    let json_bytes = json_slice?;
    let bin = bin_slice.unwrap_or(&[]);
    let json_str = std::str::from_utf8(json_bytes).ok()?;
    let root = JsonParser::new(json_str).parse_value()?;

    let buffer_views = root.get("bufferViews")?.as_array()?;
    let accessors = root.get("accessors")?.as_array()?;
    let meshes = root.get("meshes")?.as_array()?;
    let nodes = root.get("nodes").and_then(JsonVal::as_array);
    let materials = root.get("materials").and_then(JsonVal::as_array);

    // Determine root nodes (nodes not referenced as children of another node)
    let node_list = nodes.map(Vec::as_slice).unwrap_or(&[]);
    let mut is_child = vec![false; node_list.len()];
    for node in node_list {
        if let Some(children) = node.get("children").and_then(JsonVal::as_array) {
            for ch in children {
                if let Some(idx) = ch.as_usize() {
                    if idx < is_child.len() {
                        is_child[idx] = true;
                    }
                }
            }
        }
    }

    let mut parts: Vec<GlbPart> = Vec::new();
    let mut min_y = f32::INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut total_tris = 0u32;

    if node_list.is_empty() {
        for mesh_idx in 0..meshes.len() {
            collect_mesh_into_part(
                meshes,
                mesh_idx,
                accessors,
                buffer_views,
                materials,
                bin,
                PartRole::Body,
                [0.0, 0.0, 0.0],
                &mut parts,
                &mut min_y,
                &mut max_y,
                &mut total_tris,
            );
        }
    } else {
        for (idx, &child_flag) in is_child.iter().enumerate() {
            if !child_flag {
                traverse_node(
                    idx,
                    node_list,
                    meshes,
                    accessors,
                    buffer_views,
                    materials,
                    bin,
                    [0.0, 0.0, 0.0],
                    PartRole::Body,
                    &mut parts,
                    &mut min_y,
                    &mut max_y,
                    &mut total_tris,
                );
            }
        }
    }

    if parts.is_empty() || !min_y.is_finite() || !max_y.is_finite() {
        return None;
    }

    Some(ParsedGlbModel {
        parts,
        min_y,
        height: (max_y - min_y).max(0.01),
        triangle_count: total_tris,
    })
}

fn classify_node_role(name: &str, inherited: PartRole) -> PartRole {
    let lower = name.to_ascii_lowercase();
    if lower.contains("head") {
        PartRole::Head
    } else if lower.contains("leg0") || lower.contains("leg2") || lower.contains("leg_fl") || lower.contains("leg_br") {
        PartRole::LegEven
    } else if lower.contains("leg1") || lower.contains("leg3") || lower.contains("leg_fr") || lower.contains("leg_bl") {
        PartRole::LegOdd
    } else if lower.contains("arm0") || lower.contains("arm_l") {
        PartRole::ArmEven
    } else if lower.contains("arm1") || lower.contains("arm_r") {
        PartRole::ArmOdd
    } else {
        inherited
    }
}

#[allow(clippy::too_many_arguments)]
fn traverse_node(
    node_idx: usize,
    nodes: &[JsonVal],
    meshes: &[JsonVal],
    accessors: &[JsonVal],
    buffer_views: &[JsonVal],
    materials: Option<&Vec<JsonVal>>,
    bin: &[u8],
    parent_offset: [f32; 3],
    inherited_role: PartRole,
    parts: &mut Vec<GlbPart>,
    min_y: &mut f32,
    max_y: &mut f32,
    total_tris: &mut u32,
) {
    let Some(node) = nodes.get(node_idx) else {
        return;
    };
    let name = node.get("name").and_then(JsonVal::as_str).unwrap_or("");
    let role = classify_node_role(name, inherited_role);
    let tr = read_vec3_json(node.get("translation")).unwrap_or([0.0, 0.0, 0.0]);
    let world_pivot = [
        parent_offset[0] + tr[0],
        parent_offset[1] + tr[1],
        parent_offset[2] + tr[2],
    ];

    if let Some(mesh_idx) = node.get("mesh").and_then(JsonVal::as_usize) {
        collect_mesh_into_part(
            meshes,
            mesh_idx,
            accessors,
            buffer_views,
            materials,
            bin,
            role,
            world_pivot,
            parts,
            min_y,
            max_y,
            total_tris,
        );
    }

    if let Some(children) = node.get("children").and_then(JsonVal::as_array) {
        for ch in children {
            if let Some(cidx) = ch.as_usize() {
                traverse_node(
                    cidx,
                    nodes,
                    meshes,
                    accessors,
                    buffer_views,
                    materials,
                    bin,
                    world_pivot,
                    role,
                    parts,
                    min_y,
                    max_y,
                    total_tris,
                );
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn collect_mesh_into_part(
    meshes: &[JsonVal],
    mesh_idx: usize,
    accessors: &[JsonVal],
    buffer_views: &[JsonVal],
    materials: Option<&Vec<JsonVal>>,
    bin: &[u8],
    role: PartRole,
    pivot: [f32; 3],
    parts: &mut Vec<GlbPart>,
    min_y: &mut f32,
    max_y: &mut f32,
    total_tris: &mut u32,
) {
    let Some(mesh) = meshes.get(mesh_idx) else {
        return;
    };
    let Some(prims) = mesh.get("primitives").and_then(JsonVal::as_array) else {
        return;
    };

    let mut verts: Vec<GlbVertex> = Vec::new();
    for prim in prims {
        let Some(attrs) = prim.get("attributes") else {
            continue;
        };
        let Some(pos_acc) = attrs.get("POSITION").and_then(JsonVal::as_usize) else {
            continue;
        };
        let positions = read_accessor_vec3(accessors, buffer_views, bin, pos_acc);
        if positions.is_empty() {
            continue;
        }
        let normals = attrs
            .get("NORMAL")
            .and_then(JsonVal::as_usize)
            .map(|a| read_accessor_vec3(accessors, buffer_views, bin, a))
            .unwrap_or_default();
        let colors = attrs
            .get("COLOR_0")
            .and_then(JsonVal::as_usize)
            .map(|a| read_accessor_color3(accessors, buffer_views, bin, a))
            .unwrap_or_default();

        let (base_col, roughness, emissive_rgb) = read_material(materials, prim.get("material").and_then(JsonVal::as_usize));
        let emissive_strength = emissive_rgb[0].max(emissive_rgb[1]).max(emissive_rgb[2]);

        let indices: Vec<usize> = match prim.get("indices").and_then(JsonVal::as_usize) {
            Some(idx_acc) => read_accessor_indices(accessors, buffer_views, bin, idx_acc),
            None => (0..positions.len()).collect(),
        };

        for tri in indices.chunks_exact(3) {
            let (i0, i1, i2) = (tri[0], tri[1], tri[2]);
            if i0 >= positions.len() || i1 >= positions.len() || i2 >= positions.len() {
                continue;
            }
            for &vi in &[i0, i1, i2] {
                let p = positions[vi];
                let wy = pivot[1] + p[1];
                if wy < *min_y {
                    *min_y = wy;
                }
                if wy > *max_y {
                    *max_y = wy;
                }
                let n = normals.get(vi).copied().unwrap_or([0.0, 1.0, 0.0]);
                let vc = colors.get(vi).copied().unwrap_or([1.0, 1.0, 1.0]);
                let color = if emissive_strength > 0.2 {
                    [
                        (vc[0] * base_col[0] + emissive_rgb[0]).min(1.0),
                        (vc[1] * base_col[1] + emissive_rgb[1]).min(1.0),
                        (vc[2] * base_col[2] + emissive_rgb[2]).min(1.0),
                    ]
                } else {
                    [vc[0] * base_col[0], vc[1] * base_col[1], vc[2] * base_col[2]]
                };
                verts.push(GlbVertex {
                    pos: p,
                    norm: n,
                    color,
                    emissive: emissive_strength,
                    roughness,
                });
            }
            *total_tris += 1;
        }
    }

    if !verts.is_empty() {
        parts.push(GlbPart { role, pivot, verts });
    }
}

fn read_material(materials: Option<&Vec<JsonVal>>, mat_idx: Option<usize>) -> ([f32; 3], f32, [f32; 3]) {
    let default = ([1.0, 1.0, 1.0], 0.85, [0.0, 0.0, 0.0]);
    let Some(list) = materials else {
        return default;
    };
    let Some(idx) = mat_idx else {
        return default;
    };
    let Some(mat) = list.get(idx) else {
        return default;
    };
    let mut base = [1.0f32, 1.0, 1.0];
    let mut rough = 0.85f32;
    if let Some(pbr) = mat.get("pbrMetallicRoughness") {
        if let Some(arr) = pbr.get("baseColorFactor").and_then(JsonVal::as_array) {
            if arr.len() >= 3 {
                base[0] = arr[0].as_f32().unwrap_or(1.0);
                base[1] = arr[1].as_f32().unwrap_or(1.0);
                base[2] = arr[2].as_f32().unwrap_or(1.0);
            }
        }
        if let Some(rf) = pbr.get("roughnessFactor").and_then(JsonVal::as_f32) {
            rough = rf.clamp(0.05, 1.0);
        }
    }
    let emissive = read_vec3_json(mat.get("emissiveFactor")).unwrap_or([0.0, 0.0, 0.0]);
    (base, rough, emissive)
}

fn accessor_slice<'a>(
    accessors: &[JsonVal],
    buffer_views: &[JsonVal],
    bin: &'a [u8],
    acc_idx: usize,
) -> Option<(&'a [u8], usize, u32, usize, String)> {
    let acc = accessors.get(acc_idx)?;
    let bv_idx = acc.get("bufferView")?.as_usize()?;
    let bv = buffer_views.get(bv_idx)?;
    let bv_offset = bv.get("byteOffset").and_then(JsonVal::as_usize).unwrap_or(0);
    let acc_offset = acc.get("byteOffset").and_then(JsonVal::as_usize).unwrap_or(0);
    let count = acc.get("count")?.as_usize()?;
    let comp_type = acc.get("componentType")?.as_usize()? as u32;
    let acc_type = acc.get("type")?.as_str()?.to_string();
    let stride = bv.get("byteStride").and_then(JsonVal::as_usize).unwrap_or(0);
    let start = bv_offset.checked_add(acc_offset)?;
    if start > bin.len() {
        return None;
    }
    Some((&bin[start..], count, comp_type, stride, acc_type))
}

fn read_accessor_vec3(
    accessors: &[JsonVal],
    buffer_views: &[JsonVal],
    bin: &[u8],
    acc_idx: usize,
) -> Vec<[f32; 3]> {
    let Some((slice, count, comp_type, stride, _)) = accessor_slice(accessors, buffer_views, bin, acc_idx) else {
        return Vec::new();
    };
    if comp_type != 5126 {
        return Vec::new();
    }
    let elem_stride = if stride >= 12 { stride } else { 12 };
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let off = i * elem_stride;
        if off + 12 > slice.len() {
            break;
        }
        let x = read_f32_le(slice, off).unwrap_or(0.0);
        let y = read_f32_le(slice, off + 4).unwrap_or(0.0);
        let z = read_f32_le(slice, off + 8).unwrap_or(0.0);
        out.push([x, y, z]);
    }
    out
}

fn read_accessor_color3(
    accessors: &[JsonVal],
    buffer_views: &[JsonVal],
    bin: &[u8],
    acc_idx: usize,
) -> Vec<[f32; 3]> {
    let Some((slice, count, comp_type, stride, acc_type)) =
        accessor_slice(accessors, buffer_views, bin, acc_idx)
    else {
        return Vec::new();
    };
    let comps = if acc_type == "VEC4" { 4 } else { 3 };
    let mut out = Vec::with_capacity(count);
    if comp_type == 5126 {
        let elem_stride = if stride >= comps * 4 { stride } else { comps * 4 };
        for i in 0..count {
            let off = i * elem_stride;
            if off + 12 > slice.len() {
                break;
            }
            out.push([
                read_f32_le(slice, off).unwrap_or(1.0),
                read_f32_le(slice, off + 4).unwrap_or(1.0),
                read_f32_le(slice, off + 8).unwrap_or(1.0),
            ]);
        }
    } else if comp_type == 5121 {
        let elem_stride = if stride >= comps { stride } else { comps };
        for i in 0..count {
            let off = i * elem_stride;
            if off + 3 > slice.len() {
                break;
            }
            out.push([
                f32::from(slice[off]) / 255.0,
                f32::from(slice[off + 1]) / 255.0,
                f32::from(slice[off + 2]) / 255.0,
            ]);
        }
    } else if comp_type == 5123 {
        let elem_stride = if stride >= comps * 2 { stride } else { comps * 2 };
        for i in 0..count {
            let off = i * elem_stride;
            if off + 6 > slice.len() {
                break;
            }
            out.push([
                f32::from(read_u16_le(slice, off).unwrap_or(65535)) / 65535.0,
                f32::from(read_u16_le(slice, off + 2).unwrap_or(65535)) / 65535.0,
                f32::from(read_u16_le(slice, off + 4).unwrap_or(65535)) / 65535.0,
            ]);
        }
    }
    out
}

fn read_accessor_indices(
    accessors: &[JsonVal],
    buffer_views: &[JsonVal],
    bin: &[u8],
    acc_idx: usize,
) -> Vec<usize> {
    let Some((slice, count, comp_type, stride, _)) = accessor_slice(accessors, buffer_views, bin, acc_idx) else {
        return Vec::new();
    };
    let mut out = Vec::with_capacity(count);
    match comp_type {
        5123 => {
            let step = if stride >= 2 { stride } else { 2 };
            for i in 0..count {
                if let Some(v) = read_u16_le(slice, i * step) {
                    out.push(v as usize);
                }
            }
        }
        5125 => {
            let step = if stride >= 4 { stride } else { 4 };
            for i in 0..count {
                if let Some(v) = read_u32_le(slice, i * step) {
                    out.push(v as usize);
                }
            }
        }
        5121 => {
            let step = stride.max(1);
            for i in 0..count {
                if let Some(&v) = slice.get(i * step) {
                    out.push(v as usize);
                }
            }
        }
        _ => {}
    }
    out
}

fn read_vec3_json(val: Option<&JsonVal>) -> Option<[f32; 3]> {
    let arr = val?.as_array()?;
    if arr.len() < 3 {
        return None;
    }
    Some([arr[0].as_f32()?, arr[1].as_f32()?, arr[2].as_f32()?])
}

#[inline]
fn read_u16_le(buf: &[u8], off: usize) -> Option<u16> {
    let b: [u8; 2] = buf.get(off..off + 2)?.try_into().ok()?;
    Some(u16::from_le_bytes(b))
}

#[inline]
fn read_u32_le(buf: &[u8], off: usize) -> Option<u32> {
    let b: [u8; 4] = buf.get(off..off + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(b))
}

#[inline]
fn read_f32_le(buf: &[u8], off: usize) -> Option<f32> {
    let b: [u8; 4] = buf.get(off..off + 4)?.try_into().ok()?;
    Some(f32::from_le_bytes(b))
}

// ============================================================================
// Minimal 100%-Safe Zero-Dependency JSON Parser for glTF 2.0 Chunks
// ============================================================================

#[derive(Debug, Clone)]
enum JsonVal {
    Null,
    #[allow(dead_code)]
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<JsonVal>),
    Obj(HashMap<String, JsonVal>),
}

impl JsonVal {
    fn get(&self, key: &str) -> Option<&JsonVal> {
        match self {
            JsonVal::Obj(map) => map.get(key),
            _ => None,
        }
    }

    fn as_array(&self) -> Option<&Vec<JsonVal>> {
        match self {
            JsonVal::Arr(v) => Some(v),
            _ => None,
        }
    }

    fn as_str(&self) -> Option<&str> {
        match self {
            JsonVal::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }

    fn as_f32(&self) -> Option<f32> {
        match self {
            JsonVal::Num(n) => Some(*n as f32),
            _ => None,
        }
    }

    fn as_usize(&self) -> Option<usize> {
        match self {
            JsonVal::Num(n) if *n >= 0.0 => Some(*n as usize),
            _ => None,
        }
    }
}

struct JsonParser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> JsonParser<'a> {
    fn new(src: &'a str) -> Self {
        Self {
            bytes: src.as_bytes(),
            pos: 0,
        }
    }

    fn skip_ws(&mut self) {
        while self.pos < self.bytes.len() && matches!(self.bytes[self.pos], b' ' | b'\t' | b'\n' | b'\r') {
            self.pos += 1;
        }
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }

    fn parse_value(&mut self) -> Option<JsonVal> {
        self.skip_ws();
        match self.peek()? {
            b'{' => self.parse_object(),
            b'[' => self.parse_array(),
            b'"' => self.parse_string().map(JsonVal::Str),
            b't' => {
                if self.bytes.get(self.pos..self.pos + 4) == Some(b"true") {
                    self.pos += 4;
                    Some(JsonVal::Bool(true))
                } else {
                    None
                }
            }
            b'f' => {
                if self.bytes.get(self.pos..self.pos + 5) == Some(b"false") {
                    self.pos += 5;
                    Some(JsonVal::Bool(false))
                } else {
                    None
                }
            }
            b'n' => {
                if self.bytes.get(self.pos..self.pos + 4) == Some(b"null") {
                    self.pos += 4;
                    Some(JsonVal::Null)
                } else {
                    None
                }
            }
            b'-' | b'0'..=b'9' => self.parse_number(),
            _ => None,
        }
    }

    fn parse_object(&mut self) -> Option<JsonVal> {
        self.pos += 1; // '{'
        let mut map = HashMap::new();
        self.skip_ws();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            return Some(JsonVal::Obj(map));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            self.skip_ws();
            if self.peek() != Some(b':') {
                return None;
            }
            self.pos += 1;
            let val = self.parse_value()?;
            map.insert(key, val);
            self.skip_ws();
            match self.peek() {
                Some(b',') => self.pos += 1,
                Some(b'}') => {
                    self.pos += 1;
                    return Some(JsonVal::Obj(map));
                }
                _ => return None,
            }
        }
    }

    fn parse_array(&mut self) -> Option<JsonVal> {
        self.pos += 1; // '['
        let mut arr = Vec::new();
        self.skip_ws();
        if self.peek() == Some(b']') {
            self.pos += 1;
            return Some(JsonVal::Arr(arr));
        }
        loop {
            let val = self.parse_value()?;
            arr.push(val);
            self.skip_ws();
            match self.peek() {
                Some(b',') => self.pos += 1,
                Some(b']') => {
                    self.pos += 1;
                    return Some(JsonVal::Arr(arr));
                }
                _ => return None,
            }
        }
    }

    fn parse_string(&mut self) -> Option<String> {
        if self.peek() != Some(b'"') {
            return None;
        }
        self.pos += 1;
        let mut out = String::new();
        while self.pos < self.bytes.len() {
            let b = self.bytes[self.pos];
            self.pos += 1;
            if b == b'"' {
                return Some(out);
            }
            if b == b'\\' {
                let esc = *self.bytes.get(self.pos)?;
                self.pos += 1;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let hex = std::str::from_utf8(self.bytes.get(self.pos..self.pos + 4)?).ok()?;
                        self.pos += 4;
                        if let Ok(code) = u32::from_str_radix(hex, 16) {
                            if let Some(ch) = char::from_u32(code) {
                                out.push(ch);
                            }
                        }
                    }
                    _ => out.push(char::from(esc)),
                }
            } else {
                out.push(char::from(b));
            }
        }
        None
    }

    fn parse_number(&mut self) -> Option<JsonVal> {
        let start = self.pos;
        if self.peek() == Some(b'-') {
            self.pos += 1;
        }
        while self.pos < self.bytes.len()
            && matches!(self.bytes[self.pos], b'0'..=b'9' | b'.' | b'e' | b'E' | b'+' | b'-')
        {
            self.pos += 1;
        }
        let s = std::str::from_utf8(&self.bytes[start..self.pos]).ok()?;
        s.parse::<f64>().ok().map(JsonVal::Num)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_sculpted_horse_glb_from_disk() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../public/assets/models/minecraft/horse.glb");
        if let Ok(bytes) = std::fs::read(path) {
            let model = parse_glb(&bytes).expect("horse.glb should parse cleanly in pure Rust");
            assert!(model.triangle_count > 5_000);
            assert!(model.parts.len() >= 5);
            assert!(model.height > 0.5);
            let mut gpu = Vec::new();
            model.emit_instance(&mut gpu, 0.0, 64.0, 0.0, 0.5, 1.0, 2.1, false);
            assert_eq!(gpu.len(), (model.triangle_count as usize) * 3 * 13);
        }
    }
}
