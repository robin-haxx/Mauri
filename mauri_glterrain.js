// ============================================
// GL TERRAIN; height-field relief on the GPU  (opt-in: ?terrain=gl, needs ?render=gl)
// ============================================
// Renders the terrain as a lit, displaced height-field mesh in the same WebGL canvas as
// the sprite batch, replacing the CPU-baked relief buffer. Wins over the bake:
//   • real normal-based hillshading from the heightmap (sun + ambient + distance haze).
//   • continuous N–S scroll: the mesh re-projects from the world heightmap every frame,
//     so a year pan just moves the camera window (the old per-row bake had to crossfade).
//   • one land can ease into the next (an endless run's new land every four years): see morph.
//   • same plan-oblique projection as Projection.groundY, so terrain and cast line up.
// No depth buffer: the height-field is drawn far→near (painter's algorithm); sprites draw
// after, on top. Only runs when Terrain-GL and GLBatch are active and relief is on.

const GLTerrain = {
  requested: false,     // ?terrain=gl on the URL
  enabled: false,       // requested AND GLBatch has a live context
  _prog: null,
  _mesh: null,          // the land on screen (see _meshSteps): its GL buffers, size, rows and blocks
  _ready: null,         // ...and the next one, made ahead of time (prepareSteps)
  _buffers: null,       // _mesh.buffers: { pos, nrm, idx, colByKey (per season), old… (see morph) }
  _dims: null,          // _mesh.dims: { cols, rows, worldW, worldH, key }  (rebuild trigger)
  _buildSerial: 0,      // last build id stamped on a terrain (see _keyOf)
  _loc: {},

  // ---- visibility culling ------------------------------------------------------
  // The mesh spans the whole world, but in Free Play's 2×2 world only about a third of it is on
  // screen at once, and its cost is per-vertex, not per-pixel. Indices are laid out in blocks
  // of BLOCK_COLS quad columns (see build) so draw() can skip everything that can't reach the
  // frame (see _drawVisible). Set cull = false to draw the whole mesh (for comparisons).
  BLOCK_COLS: 64,
  cull: true,

  // ---- terrain-resolution cap (offscreen) ------------------------------------
  // A smooth shaded height-field gains far less from supersampling than pixel-art
  // sprites, so render it into an offscreen buffer capped at CONFIG.terrainMaxSS and
  // blit up with a linear filter. Only engages when the live SS exceeds the cap; any
  // GL failure falls back to a direct draw permanently.
  _fbo: null, _fboTex: null, _fboW: 0, _fboH: 0, _fboFailed: false,
  _blitProg: null, _blitBuf: null, _aBlitPos: 0, _uBlitTex: null,

  // ---- quality (performance mode; see setPerfMode in mauri_sketch.js) ---------------------
  // decimate: build the mesh with a vertex every round(terrain.detail) render cells, i.e. at the
  // gameplay grid's own resolution (¼ of the triangles at the default 2× terrain detail),
  // colours averaged down so contour lines stay continuous. waterSteps: the caustic loop
  // length in the water shader (its most expensive part per pixel).
  decimate: false,
  waterSteps: 2,
  _progWaterSteps: 0,   // the waterSteps the current program was compiled with
  skirtStep: 0,         // columns between noise samples in the over-scan skirt (0 = auto; 1 = all)

  setQuality({ decimate, waterSteps } = {}) {
    if (decimate != null) this.decimate = !!decimate;   // takes effect at the next build()
    if (waterSteps != null) this.waterSteps = Math.max(1, Math.min(4, waterSteps | 0));
  },

  available() {
    return this.enabled && typeof GLBatch !== 'undefined' && GLBatch.enabled && GLBatch.gl;
  },

  // The render-cell step between mesh vertices for this terrain (1 = every render cell). A look
  // that carves the land in facets (GLStyle, mauri_glstyles.js) asks for a coarser one.
  _meshStride(terrain) {
    const facet = (typeof GLStyle !== 'undefined') ? GLStyle.meshStride(terrain) : 0;
    if (facet) return facet;
    return this.decimate ? Math.max(1, Math.round((terrain && terrain.detail) || 1)) : 1;
  },

  // Whether the vertex colours carry the topo bands ('baked', Classic's look) or not ('clean': a
  // style draws its own lines, or none).
  _colourMode() {
    return (typeof GLStyle !== 'undefined') ? GLStyle.colourMode() : 'baked';
  },

  // The program for the current look and water quality: Classic's (below) or a style's
  // (GLStyle.buildTerrainProgram). Each is compiled once and kept, so switching back is free.
  _progs: null,
  _progKey: null,
  _ensureProgram(gl) {
    const look = (typeof GLStyle !== 'undefined') ? GLStyle.programKey() : 'classic';
    const key = look + '/' + this.waterSteps;
    if (this._prog && this._progKey === key) return;
    const cache = this._progs || (this._progs = {});
    let e = cache[key];
    if (!e) {
      if (look === 'classic') e = this._buildProgram(gl);
      else {
        try { e = GLStyle.buildTerrainProgram(gl, look, this.waterSteps); }
        catch (err) { GLStyle.fail(err && err.message); return this._ensureProgram(gl); }
      }
      cache[key] = e;
    }
    this._prog = e.prog; this._loc = e.loc;
    this._aWorld = e.a.aWorld; this._aNormal = e.a.aNormal;
    this._aColCur = e.a.aColCur; this._aColNext = e.a.aColNext;
    this._aOld = e.a.aOld; this._aOldN = e.a.aOldN; this._aOldCol = e.a.aOldCol;
    this._progKey = key;
    this._progWaterSteps = this.waterSteps;
    this._styled = look !== 'classic';
  },

  // A linked terrain program's uniform and attribute locations: the names every terrain program
  // shares, plus `extra` uniforms of its own.
  _entryFor(gl, p, extra) {
    const U = ['uK','uLIFT','uBASE','uMorph','uScrollX','uScrollY','uViewX','uViewY','uViewZoom','uSS','uW','uH',
               'uSeasonBlend','uWorldH','uSun','uAmbient','uFrost','uFrostCol','uHazeCol','uHazeAmt',
               'uTime','uWaterCol','uSunCol','uSkyCol','uCold','uColdTint','uSnowLine','uSnowCol',
               'uAlpha','uWaterOnly'].concat(extra || []);
    const loc = {};
    for (const u of U) loc[u] = gl.getUniformLocation(p, u);
    const a = {};
    for (const n of ['aWorld', 'aNormal', 'aColCur', 'aColNext', 'aOld', 'aOldN', 'aOldCol']) a[n] = gl.getAttribLocation(p, n);
    return { prog: p, loc, a };
  },

  // ---- program -----------------------------------------------------------------
  _buildProgram(gl) {
    const vs =
      'attribute vec4 aWorld;attribute vec3 aNormal;attribute vec3 aColCur;attribute vec3 aColNext;' +
      // The land this one is easing in over (uMorph 0 → 1): its height, whether it was water, and
      // when that changes; its slope and colour. Switched off (uMorph 1) the rest of the time.
      'attribute vec3 aOld;attribute vec3 aOldN;attribute vec3 aOldCol;uniform float uMorph,uBASE;' +
      'uniform float uK,uLIFT,uScrollX,uScrollY,uViewX,uViewY,uViewZoom,uSS,uW,uH,uSeasonBlend,uWorldH;' +
      'varying vec3 vN;varying vec3 vCol;varying float vHaze;varying float vWater;varying vec2 vWorld;varying vec2 vPaint;varying float vElev;varying float vDown;' +
      'void main(){' +
      '  float lx=aWorld.x-uScrollX; float ly=aWorld.y-uScrollY;' +
      '  float elev=mix(aOld.x,aWorld.z,uMorph);' +
      '  float paintX=lx; float paintY=ly*uK - elev*uLIFT + uBASE;' +   // Projection.groundY, relief on
      '  float sx=uSS*(uViewX+paintX*uViewZoom);' +
      '  float sy=uSS*(uViewY+paintY*uViewZoom);' +
      '  gl_Position=vec4(sx/uW*2.0-1.0, 1.0 - sy/uH*2.0, 0.0, 1.0);' +
      '  vN=mix(aOldN,aNormal,uMorph); vCol=mix(aOldCol,mix(aColCur,aColNext,uSeasonBlend),uMorph);' +
      '  vHaze=clamp(1.0 - aWorld.y/uWorldH, 0.0, 1.0);' +               // far (small worldY) → 1
      '  vDown=clamp(0.5 - 0.5*gl_Position.y, 0.0, 1.0);' +             // SCREEN Y: 0 at top (far), 1 at bottom (near)
      '  vWater=uMorph<aOld.z ? aOld.y : aWorld.w; vWorld=aWorld.xy; vPaint=vec2(paintX,paintY); vElev=elev;' +
      '}';
    // Lighting: two-tone daylight; a warm sun key + a cool sky fill for the ambient.
    // Water (vWater=1) rides the same light with a ripple normal. Then, in order:
    //   • CLIMATE SNOW above uSnowLine, which drops with the glacial (flatter ground holds more).
    //   • aerial haze on the far ridge, • seasonal frost tint,
    //   • GLACIAL GRADE; desaturate + cool + darken by uCold (0..1 severity).
    const fs =
      'precision mediump float;' +
      'varying vec3 vN;varying vec3 vCol;varying float vHaze;varying float vWater;varying vec2 vWorld;varying vec2 vPaint;varying float vElev;varying float vDown;' +
      'uniform vec3 uSun;uniform float uAmbient;uniform float uFrost;uniform vec3 uFrostCol;' +
      'uniform vec3 uHazeCol;uniform float uHazeAmt;uniform float uTime;uniform vec3 uWaterCol;' +
      'uniform vec3 uSunCol;uniform vec3 uSkyCol;uniform float uCold;uniform vec3 uColdTint;' +
      'uniform float uSnowLine;uniform vec3 uSnowCol;uniform float uAlpha;uniform float uWaterOnly;' +
      'void main(){' +
      '  if(uWaterOnly>0.5 && vWater<0.5) discard;' +   // the water-over-trees pass: water only
      '  vec3 sun=normalize(uSun); vec3 N=normalize(vN); vec3 col;' +
      '  if(vWater>0.5){' +
      // Caustic water-turbulence effect (after David Hoskins / joltz0r). Sampled in the terrain
      // paint space (vPaint), so the ripple field lies in the same tilted plane as the terrain.
      '    float time=uTime*0.1+23.0;' +
      // Anisotropic: tight across the swell (paintX), stretched along the crest (paintY), so
      // ripples read as long wave lines. Rolled in +X over time so the swell washes shoreward.
      '    vec2 uvw=vPaint*vec2(0.0090,0.0026);' +
      '    uvw.x+=uTime*0.030;' +
      '    vec2 p=mod(uvw*6.28318530718,6.28318530718)-250.0;' +
      '    vec2 iq=p; float c=1.0; float inten=0.005;' +
      // PERF: this loop runs per water fragment every frame; the most expensive thing on the
      // terrain. Each step trades against water fill cost; 2 keeps the long-wave character
      // (the output is banded to 4 levels below, so a 3rd step is barely visible). Performance
      // mode compiles it with 1 (see setQuality).
      '    const int WATER_STEPS=' + this.waterSteps + ';' +
      '    for(int n=0;n<WATER_STEPS;n++){' +
      '      float t=time*(1.0-(3.5/float(n+1)));' +
      '      iq=p+vec2(cos(t-iq.x)+sin(t+iq.y), sin(t-iq.y)+cos(t+iq.x));' +
      '      c+=1.0/length(vec2(p.x/(sin(iq.x+t)/inten), p.y/(cos(iq.y+t)/inten)));' +
      '    }' +
      '    c/=float(WATER_STEPS); c=1.17-pow(c,1.4);' +
      '    float c2=c*c; float h=c2*c2*c2*c2;' +   // c^8 without an exp/log pow

      // Posterize the highlight into a few bands so the foam reads stepped.
      '    h=floor(h*16.0+0.5)/16.0;' +
      '    vec3 caustic=clamp(vec3(h)+vec3(0.0,0.42,0.5),0.0,1.0);' +
      // Deep cells stay darker & bluer (toward uWaterCol); shallows lift to the bright ripples.
      '    float depth=clamp(vElev*6.0,0.0,1.0);' +
      '    caustic=mix(mix(uWaterCol,caustic,0.55), caustic, depth);' +
      // Ride the scene light so the sea dims at dusk/night with the rest of the land.
      '    vec3 sceneLit=uSkyCol*uAmbient+uSunCol*(1.0-uAmbient);' +
      '    col=caustic*mix(vec3(1.0),sceneLit,0.6);' +
      '  } else {' +
      // Foreground contrast: drop the ambient fill toward the camera (vDown→1), so near slopes
      // fall to a deeper shadow and the sun reads with real relief up close.
      '    float amb=uAmbient*(1.0 - 0.34*vDown);' +
      '    float d=max(0.0,dot(N,sun));' +
      '    col=vCol*(uSkyCol*amb + uSunCol*(1.0-amb)*d);' +
      '    float flatness=clamp(N.z,0.0,1.0);' +
      '    float snow=smoothstep(uSnowLine, uSnowLine+0.14, vElev)*(0.35+0.65*flatness);' +
      '    vec3 snowLit=uSnowCol*(uSkyCol*amb + uSunCol*(1.0-amb)*d);' +
      '    col=mix(col, snowLit, snow);' +
      '  }' +
      // Screen-space light gradient: dim the up-screen distance, lift the down-screen foreground.
      '  col*=mix(0.90, 1.12, vDown);' +
      '  col=mix(col,uHazeCol, uHazeAmt*vHaze*vHaze);' +                  // atmospheric depth on the far ridge
      '  col=mix(col,uFrostCol, uFrost*0.30);' +                          // winter frost tint (was a 2D overlay)
      '  float g=dot(col, vec3(0.299,0.587,0.114));' +                    // luminance for the glacial desaturate
      '  col=mix(col, vec3(g), uCold*0.50*(1.0 - 0.5*vDown));' +          // ease the grey wash near the camera (keep foreground colour)
      '  col*=mix(vec3(1.0), uColdTint, uCold);' +
      '  col*=(1.0 - uCold*0.10);' +
      '  gl_FragColor=vec4(col,uAlpha);' +
      '}';
    const co = (ty, src) => { const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, co(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, co(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return this._entryFor(gl, p);
  },

  // ---- geometry (static; rebuilt only when the terrain grid changes) -----------
  // The name of this land's mesh. Keyed on the terrain OBJECT too (a build id stamped on it),
  // not just its size and seed: every level load makes a new TerrainGenerator, and a journey
  // tile carried on from the one before keeps the same seed and size but fits the heights to
  // its own area (and plans its own tarns), so a key of size + seed alone kept the last tile's
  // mesh: its heights and its sea, drawn as water over the new tile's lowland (the "sea bug").
  // The land alone (its ground, whatever look it is drawn in); _keyOf adds the mesh's spacing and
  // colour mode, which a change of look can alter without the land changing.
  _landKey(terrain) {
    if (!terrain._glBuildId) terrain._glBuildId = ++this._buildSerial;
    return terrain.renderCols + 'x' + terrain.renderRows + '@' + terrain.worldW + 'x' + terrain.worldH + '#' +
      (terrain.glacialAdvance || 0) + ':' + (terrain.seed || 0) + '~' + terrain._glBuildId;
  },
  _keyOf(terrain) {
    return this._landKey(terrain) + '/' + this._meshStride(terrain) + '|' + this._colourMode();
  },

  // Make the mesh for this land, if it isn't the one in hand already: the one prepared for it
  // ahead of time (prepareSteps), or a new one, all in one go. A new look on the same land reuses
  // that land's ground (the sampled skirt is the slow part), so the change is a short hitch.
  build(terrain) {
    if (!this.available() || !terrain || !terrain.renderHeightMap) return false;
    const key = this._keyOf(terrain);
    if (this._mesh && this._mesh.dims.key === key) return true;   // already built for this land
    let mesh = this._ready && this._ready.dims.key === key ? this._ready : null;
    if (!mesh) {
      const out = {}, land = this._landKey(terrain);
      const reuse = [this._mesh, this._ready].find(m => m && m.src && m.landKey === land) || null;
      for (const _ of this._meshSteps(terrain, null, out, reuse)) { /* straight through */ }
      mesh = out.mesh;
    }
    if (!mesh) return false;
    // A new look on the land on screen leaves a next land made ahead of time where it is (it is
    // redrawn in the new look from its own ground when its turn comes); anything else supersedes it.
    const restyle = !!(this._mesh && this._mesh.landKey && this._mesh.landKey === mesh.landKey);
    this._free(this._mesh);   // (or the per-season colour buffers leak a full set each time)
    if (this._ready && this._ready !== mesh && !restyle) this._free(this._ready);
    if (!restyle || this._ready === mesh) this._ready = null;
    this._mesh = mesh;
    this._buffers = mesh.buffers; this._dims = mesh.dims;
    return true;
  },

  // The mesh for a land that isn't on screen yet, a little at a time (a generator that stops
  // every few rows): the next build() for that land takes it up at once. `from`, the land on
  // screen now, adds what the new mesh needs to ease in over it (see `morph`). LAND_PREP runs this.
  *prepareSteps(terrain, from, season) {
    const out = {};
    this.dropReady();
    yield* this._meshSteps(terrain, from ? { terrain: from, season } : null, out);
    this._ready = out.mesh || null;
  },
  dropReady() { this._free(this._ready); this._ready = null; },

  _free(mesh) {
    if (!mesh || !GLBatch.gl) return;
    const gl = GLBatch.gl, b = mesh.buffers;
    [b.pos, b.nrm, b.idx, b.old, b.oldNrm, b.oldCol].forEach(x => x && gl.deleteBuffer(x));
    for (const k in b.colByKey) gl.deleteBuffer(b.colByKey[k]);
    if (typeof GLStyle !== 'undefined') GLStyle.freeMesh(mesh);
  },

  // Whether the mesh for this land is one that can ease in over the land before it.
  easesIn(terrain) {
    const key = this.available() && terrain.renderHeightMap ? this._keyOf(terrain) : null;
    return !!key && [this._ready, this._mesh].some(m => m && m.dims.key === key && m.buffers.old);
  },

  // How far the land on screen has turned into the new one, 0..1 (YEAR_VIEW). Only a mesh
  // prepared `from` another land can show less than 1; once it is there the old land is let go.
  morph: 1,
  setMorph(m) {
    this.morph = m;
    const b = this._mesh && this._mesh.buffers;
    if (m < 1 || !b || !b.old) return;
    const gl = GLBatch.gl;
    for (const k of ['old', 'oldNrm', 'oldCol']) { gl.deleteBuffer(b[k]); b[k] = null; }
  },

  // The mesh's build. Stops after each row of each pass. `reuse`, a mesh of this same land, lends
  // its ground (heights, biomes, base colours of the world and skirt rows) so only the mesh is
  // made again (a change of look: another spacing or colour mode).
  *_meshSteps(terrain, from, out, reuse) {
    const gl = GLBatch.gl, key = this._keyOf(terrain);
    const cols = terrain.renderCols, rows = terrain.renderRows;
    const worldW = terrain.worldW, worldH = terrain.worldH;
    const stride = this._meshStride(terrain);
    this._ensureProgram(gl);

    // FAR/NEAR over-scan skirt; real receding terrain past the world's edges, so the tilted
    // plane fills the frame. Sample fresh terrain for a band of rows above (worldY<0) and
    // below (worldY>worldH) the world, as deep as the steepest view can show.
    // (A larger land's areas are a set size, not a window: the window depth is the view's.)
    const winWorldH = (terrain.hasWorldGrid && terrain._landCfg) ? terrain.viewH
      : (terrain.hasWorldGrid && terrain.worldGridRows) ? worldH / terrain.worldGridRows : worldH;
    const margin = Projection.OVERSCAN * winWorldH;
    const dyMesh = worldH / Math.max(1, rows - 1);        // world units between world mesh rows
    // Skirt rows at the world's row pitch, coarsened by SKIRT_STEP (invisible in the hazed
    // distance, keeps the added mesh modest). Full column width, so no side seam.
    const SKIRT_STEP = 2;
    const skirt = Math.max(1, Math.round(margin / (dyMesh * SKIRT_STEP)));
    const extRows = skirt + rows + skirt;
    // ext-row → world render-row (may be <0 far or >=rows near) and its world Y.
    const worldYs = new Float32Array(extRows);
    for (let er = 0; er < extRows; er++) {
      worldYs[er] = er < skirt ? -margin * (skirt - er) / skirt
        : er >= skirt + rows ? worldH + margin * (er - skirt - rows + 1) / skirt
          : ((er - skirt) / Math.max(1, rows - 1)) * worldH;
    }
    let geom = { cols, rows, skirt, extRows, worldYs, worldW, worldH };
    if (reuse && reuse.geom && reuse.geom.extRows === extRows && reuse.geom.cols === cols) geom = reuse.geom;
    else reuse = null;

    // The extended source (world rows verbatim + sampled skirt rows) at render resolution. Kept
    // on the mesh: a change of look rebuilds from it, and the styles' light bake reads its heights.
    const src = reuse ? reuse.src : {};
    if (!reuse) yield* this._sourceSteps(terrain, geom, null, src);
    // ...and, to ease in over the land on screen, that land's ground at the same points.
    const old = from ? {} : null;
    if (from) yield* this._sourceSteps(from.terrain, geom, from.terrain, old);

    // Mesh vertices: every render cell, or (decimated) every `stride` cells. The world's first
    // and last rows and columns are always kept, so the mesh still spans exactly the same land.
    const colIdx = this._strideIndices(0, cols - 1, stride);
    const rowIdx = this._concatIndices(
      this._strideIndices(0, skirt - 1, stride),
      this._strideIndices(skirt, skirt + rows - 1, stride),
      this._strideIndices(skirt + rows, extRows - 1, stride));
    const mCols = colIdx.length, mRows = rowIdx.length;

    const n = mCols * mRows;
    const pos = new Float32Array(n * 4);   // x, y, elev, waterFlag
    const nrm = new Int16Array(n * 4);     // (normalised; the 4th is padding)
    const oldE = old ? new Uint16Array(n * 4) : null, oldN = old ? new Int16Array(n * 4) : null;
    // Sea cells (biome index 0 / _waterBiome) get the animated water path in the shader.
    const waterIdx = (terrain._waterBiome && terrain.biomeIndexByKey)
      ? terrain.biomeIndexByKey[terrain._waterBiome.key] : -1;
    const sea = terrain._waterBiome ? terrain._waterBiome.maxElevation : 0;
    // Hillshade contrast: heights are 0..1; scale their gradient up so slopes read. A
    // decimated mesh takes its gradient across `stride`× the distance, so scale that back.
    // Central differences between neighbouring mesh vertices (continuous across the skirt).
    const SLOPE = 6.5 / stride;
    const normals = (H, r, row, into) => {
      const rowU = rowIdx[r > 0 ? r - 1 : 0] * cols, rowD = rowIdx[r < mRows - 1 ? r + 1 : mRows - 1] * cols;
      for (let c = 0; c < mCols; c++) {
        const ec = colIdx[c], o = (r * mCols + c) * 4;
        const hl = H[row + colIdx[c > 0 ? c - 1 : 0]], hr = H[row + colIdx[c < mCols - 1 ? c + 1 : mCols - 1]];
        const nx = -(hr - hl) * SLOPE, ny = -(H[rowD + ec] - H[rowU + ec]) * SLOPE;
        const inv = 32767 / Math.sqrt(nx * nx + ny * ny + 1);
        into[o] = nx * inv; into[o + 1] = ny * inv; into[o + 2] = inv;
      }
    };
    for (let r = 0; r < mRows; r++) {
      const er = rowIdx[r], row = er * cols;
      for (let c = 0; c < mCols; c++) {
        const ec = colIdx[c], o = (r * mCols + c) * 4, ei = row + ec;
        pos[o] = (ec / Math.max(1, cols - 1)) * worldW;
        pos[o + 1] = worldYs[er];
        pos[o + 2] = src.heightMap[ei];                          // elevation 0..1
        pos[o + 3] = (src.biomeMap[ei] === waterIdx) ? 1 : 0;    // water flag
        if (!old) continue;
        // The old ground here, and when along the way (0..1) a point that was water and now
        // isn't, or the other way round, turns: as the rising or sinking ground passes sea level,
        // so a shore creeps. (A lake among the hills goes in patches.)
        const e0 = old.heightMap[ei], e1 = pos[o + 2], w0 = old.biomeMap[ei] === waterIdx ? 1 : 0;
        let when = 0.5 + 0.22 * Math.sin(pos[o] * 0.11) + 0.22 * Math.sin(pos[o + 1] * 0.13 + 1);
        if ((e0 < sea) !== (e1 < sea)) when = (sea - e0) / (e1 - e0);
        oldE[o] = e0 * 65535; oldE[o + 1] = w0 * 65535; oldE[o + 2] = Math.max(0.02, Math.min(0.98, when)) * 65535;
      }
      normals(src.heightMap, r, row, nrm);
      if (old) normals(old.heightMap, r, row, oldN);
      yield;
    }
    // Indices: one quad per cell over the mesh rows, in COLUMN BLOCKS of BLOCK_COLS quads,
    // each block holding its rows FAR→NEAR (row ascending) for painter's occlusion, so draw() can
    // issue one ranged draw per visible block covering just its visible rows (_drawVisible). A
    // quad spans a single column step on screen (the relief lifts only in y), so quads in
    // different columns never overlap, and block by block paints exactly what row by row across
    // the whole width did. (mRows-1)*(mCols-1)*6 indices; Uint32 when the mesh is large.
    const qCols = mCols - 1, qRows = mRows - 1;
    const quads = qCols * qRows;
    const idx = (n > 65535) ? new Uint32Array(quads * 6) : new Uint16Array(quads * 6);
    const idxType = (n > 65535) ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    // 32-bit indices are core in WebGL2; only WebGL1 needs OES_element_index_uint.
    const uintOK = (typeof GLBatch !== 'undefined' && GLBatch._gl2) || gl.getExtension('OES_element_index_uint');
    if (idxType === gl.UNSIGNED_INT && !uintOK) {
      // No 32-bit indices available; fall back so we never draw garbage.
      console.warn('[glterrain] mesh too large for 16-bit indices and no uint index ext; disabling');
      this.enabled = false; return;
    }
    const BLOCK = this.BLOCK_COLS;
    const nBlocks = Math.ceil(qCols / BLOCK);
    const blocks = [];
    // Per block and mesh row, the lowest and highest elevation among the block's vertices (on
    // the old ground too, while there is one): bounds each quad row's on-screen extent under the
    // relief lift (see _drawVisible).
    const eMin = new Float32Array(nBlocks * mRows), eMax = new Float32Array(nBlocks * mRows);
    let k = 0;
    // A faceted look (GLStyle) splits its quads along alternate diagonals, so the facets tile as
    // diamonds rather than a one-way sawtooth. (Same quads, same painter's order.)
    const alt = (typeof GLStyle !== 'undefined') && GLStyle.meshStride(terrain) > 0;
    for (let bi = 0; bi < nBlocks; bi++) {
      const c0 = bi * BLOCK, c1 = Math.min(qCols, c0 + BLOCK);   // quad columns [c0, c1)
      blocks.push({ first: k, perRow: (c1 - c0) * 6 });
      for (let r = 0; r < qRows; r++) {
        for (let c = c0; c < c1; c++) {
          const a = r * mCols + c, b = a + 1, d = a + mCols, e = d + 1;
          if (alt && ((r + c) & 1)) {
            idx[k++] = a; idx[k++] = d; idx[k++] = e;
            idx[k++] = a; idx[k++] = e; idx[k++] = b;
          } else {
            idx[k++] = a; idx[k++] = d; idx[k++] = b;
            idx[k++] = b; idx[k++] = d; idx[k++] = e;
          }
        }
      }
      for (let r = 0; r < mRows; r++) {
        const row = r * mCols;
        let lo = Infinity, hi = -Infinity;
        for (let c = c0; c <= c1; c++) {   // vertex columns c0..c1 (the block's quads' corners)
          const h = pos[(row + c) * 4 + 2];
          if (h < lo) lo = h;
          if (h > hi) hi = h;
          if (oldE) { const g = oldE[(row + c) * 4] / 65535; if (g < lo) lo = g; if (g > hi) hi = g; }
        }
        eMin[bi * mRows + r] = lo; eMax[bi * mRows + r] = hi;
      }
      yield;
    }
    const rowWorldY = new Float32Array(mRows);
    for (let r = 0; r < mRows; r++) rowWorldY[r] = worldYs[rowIdx[r]];

    const buffers = { pos: null, nrm: null, idx: null, old: null, oldNrm: null, oldCol: null, count: k, colByKey: {} };
    const mesh = { buffers, dims: { cols, rows, worldW, worldH, key }, idxType, idxBytes: (n > 65535) ? 4 : 2,
      extRows: mRows, blocks, eMin, eMax, rowWorldY, cols: mCols, worldW,
      // Each mesh column's world x (for picking out a tarn's quads; see _tarnBuffer).
      colX: Float32Array.from(colIdx, (ec) => (ec / Math.max(1, cols - 1)) * worldW),
      // World width of one mesh column (the last may be narrower when decimating; the cull's
      // ±1-column margin covers it).
      colW: worldW * stride / Math.max(1, cols - 1) };
    // Up to the card in pieces, so a big buffer doesn't hold a frame up.
    const PIECE = 2 << 20, self = this;
    const upload = function* (name, target, data) {
      const buf = gl.createBuffer();
      gl.bindBuffer(target, buf);
      gl.bufferData(target, data.byteLength, gl.STATIC_DRAW);
      const step = PIECE / data.BYTES_PER_ELEMENT;
      for (let i = 0; i < data.length; i += step) {
        gl.bindBuffer(target, buf);   // (the frame between may have bound others)
        gl.bufferSubData(target, i * data.BYTES_PER_ELEMENT, data.subarray(i, i + step));
        yield;
      }
      return buf;
    };
    buffers.pos = yield* upload('pos', gl.ARRAY_BUFFER, pos);
    buffers.nrm = yield* upload('nrm', gl.ARRAY_BUFFER, nrm);
    buffers.idx = yield* upload('idx', gl.ELEMENT_ARRAY_BUFFER, idx);

    // Per-season vertex colours: compute each season once and upload it to its own static GPU
    // buffer, so a season change is just a buffer bind in draw() (no re-upload). Computed at
    // render resolution by the same _computeSeasonCellColors the 2D relief uses; a decimated
    // mesh takes a weighted average, so thin contour lines fade a little instead of breaking up.
    const colours = function* (land, source, season) {
      const full = new Uint8Array(cols * extRows * 3);
      for (let r = 0; r < extRows; r += 8) {
        land._computeSeasonCellColors(season, source, { r0: r, r1: Math.min(extRows, r + 8), out: full });
        yield;
      }
      const rgba = new Uint8Array(n * 4);
      if (stride > 1) yield* self._downsampleSteps(full, cols, extRows, colIdx, rowIdx, stride, rgba);
      else for (let i = 0, j = 0; i < full.length; i += 3, j += 4) { rgba[j] = full[i]; rgba[j + 1] = full[i + 1]; rgba[j + 2] = full[i + 2]; }
      return yield* upload('col', gl.ARRAY_BUFFER, rgba);
    };
    // 'clean' colours (a style that draws its own lines, or none): the same ground without the
    // topo bands. Bit 0 of a base colour's 4th byte is its contour flag (bits 1-7, a trail's
    // strength, stay), so clearing it is all _computeSeasonCellColors needs.
    const clean = this._colourMode() === 'clean';
    const cleaned = (s) => {
      if (!clean) return s;
      const bc = new Uint8Array(s.baseColors);
      for (let i = 3; i < bc.length; i += 4) bc[i] &= 0xFE;
      return Object.assign({}, s, { baseColors: bc });
    };
    const csrc = cleaned(src);
    for (const s of ['summer', 'autumn', 'winter', 'spring']) buffers.colByKey[s] = yield* colours(terrain, csrc, s);
    if (old) {
      buffers.old = yield* upload('old', gl.ARRAY_BUFFER, oldE);
      buffers.oldNrm = yield* upload('oldNrm', gl.ARRAY_BUFFER, oldN);
      buffers.oldCol = yield* colours(from.terrain, cleaned(old), from.season || 'summer');
    }
    mesh.src = src; mesh.geom = geom; mesh.landKey = this._landKey(terrain);
    out.mesh = mesh;
  },

  // The ground under the mesh: { cols, rows, heightMap, biomeMap, baseColors } for `terrain` at
  // the points of `geom`, into `out`. Normally its own (the world's rows copied, the skirts
  // sampled); with `land`, another land's ground at those points (the one on screen, for the
  // new land to ease in over: the two share their noise, so a place in one is the same place in
  // the other, higher or lower).
  *_sourceSteps(terrain, geom, land, out) {
    const { cols, rows, skirt, extRows, worldYs, worldW, worldH } = geom;
    const heightMap = out.heightMap = new Float32Array(cols * extRows);
    const biomeMap = out.biomeMap = new Uint8Array(cols * extRows);
    const baseColors = out.baseColors = new Uint8Array(cols * extRows * 4);
    out.cols = cols; out.rows = extRows;
    const H = terrain.renderHeightMap, B = terrain.renderBiomeIndexMap, base = terrain._baseCellColors;
    const tc = terrain.config || {};
    const interval = tc.contourInterval || 1, width = (tc.contourWidth != null) ? tc.contourWidth : 0.008;
    // Skirt rows sample the noise only every `kx` render columns (the gameplay grid's pitch: at
    // the default 2× detail the world rows are themselves interpolated from that grid) and
    // interpolate between. The noise is the slowest part of the build, so this halves it.
    const kx = this.skirtStep || Math.max(1, Math.round(terrain.detail || 1));
    const lastC = cols - 1, spanC = Math.max(1, lastC);
    const some = new Float32Array(cols), rgb = [0, 0, 0];
    const edge = terrain.drawnEdgeDepth ? terrain.drawnEdgeDepth() : 0;
    const beach = terrain.biomeList[1], waterMax = terrain._waterBiome ? terrain._waterBiome.maxElevation : 0;

    // Heights: each row as it lies, from the noise (`sampled`) or from the maps in hand.
    const sampled = new Uint8Array(extRows);
    for (let er = 0; er < extRows; er++) {
      const y = worldYs[er], dst = er * cols, wr = er - skirt;
      const inside = y >= edge && y <= terrain.worldH - edge;   // (on this land, clear of its drawn-smooth edges)
      const reach = !land ? cols : inside ? Math.min(cols, Math.floor(terrain.worldW / worldW * spanC) + 1) : 0;
      if (inside && !land) {
        heightMap.set(H.subarray(wr * cols, wr * cols + cols), dst);
        biomeMap.set(B.subarray(wr * cols, wr * cols + cols), dst);
        baseColors.set(base.subarray(wr * cols * 4, (wr + 1) * cols * 4), dst * 4);
        yield;
        continue;
      }
      sampled[er] = 1;
      if (inside) this._readRow(terrain, y, worldW, spanC, reach, heightMap, dst);
      const from = inside ? Math.floor(reach / kx) * kx : 0;
      if (from < cols) {
        const at = (c) => { const x = (c / spanC) * worldW; return terrain.drawnElevation ? terrain.drawnElevation(x, y) : terrain.getElevation(x, y); };
        for (let c = from; c < cols; c += kx) some[c] = at(c);
        if (lastC % kx) some[lastC] = at(lastC);
        for (let c = Math.max(from, inside ? reach : 0); c < cols; c++) {
          const r = c % kx;
          if (!r || c === lastC) { heightMap[dst + c] = some[c]; continue; }
          const c0 = c - r, c1 = Math.min(lastC, c0 + kx);
          heightMap[dst + c] = some[c0] + (some[c1] - some[c0]) * ((c - c0) / (c1 - c0));
        }
      }
      yield;
    }
    // What grows on the sampled rows, and its colour: as TerrainGenerator works it out, a strip of
    // beach with no water by it being ordinary ground, and a tarn's water being water.
    const features = terrain.features && terrain.features.length ? terrain : null;
    for (let er = 0; er < extRows; er++) {
      if (!sampled[er]) continue;
      const dst = er * cols, up = Math.max(0, er - kx) * cols, down = Math.min(extRows - 1, er + kx) * cols;
      for (let c = 0; c < cols; c++) {
        const elev = heightMap[dst + c];
        let biome = terrain.getBiomeFromElevation(elev);
        if (biome === beach && terrain._waterBiome) {
          const l = Math.max(0, c - kx), r = Math.min(lastC, c + kx);
          if (!(heightMap[dst + l] < waterMax || heightMap[dst + r] < waterMax || heightMap[up + l] < waterMax ||
                heightMap[up + c] < waterMax || heightMap[up + r] < waterMax || heightMap[down + l] < waterMax ||
                heightMap[down + c] < waterMax || heightMap[down + r] < waterMax)) biome = terrain._fallbackBiome;
        }
        if (terrain._mixOn) biome = terrain._mixForest(biome, elev, (c / spanC) * worldW, worldYs[er]);
        if (features && features._inFeatureWater((c / spanC) * worldW, worldYs[er])) biome = terrain._waterBiome || biome;
        this._groundColor(terrain, elev, biome, rgb);
        const d4 = (dst + c) * 4;
        biomeMap[dst + c] = terrain.biomeIndexByKey[biome.key];
        baseColors[d4] = rgb[0]; baseColors[d4 + 1] = rgb[1]; baseColors[d4 + 2] = rgb[2];
        if (tc.showContours) { const m = elev % interval; baseColors[d4 + 3] = (m < width || m > interval - width) ? 1 : 0; }
      }
      yield;
    }
  },

  // One row of a land's own height map (at world y, columns spread over `worldW`), where its
  // mesh draws those heights.
  _readRow(land, y, worldW, spanC, reach, into, dst) {
    const H = land.renderHeightMap, lc = land.renderCols, lr = land.renderRows;
    const v = Math.max(0, Math.min(lr - 1, y / land.worldH * (lr - 1))), r0 = v | 0, r1 = Math.min(lr - 1, r0 + 1), fy = v - r0;
    for (let c = 0; c < reach; c++) {
      const u = Math.max(0, Math.min(lc - 1, (c / spanC) * worldW / land.worldW * (lc - 1))), c0 = u | 0, c1 = Math.min(lc - 1, c0 + 1), fx = u - c0;
      const top = H[r0 * lc + c0] + (H[r0 * lc + c1] - H[r0 * lc + c0]) * fx;
      const bot = H[r1 * lc + c0] + (H[r1 * lc + c1] - H[r1 * lc + c0]) * fx;
      into[dst + c] = top + (bot - top) * fy;
    }
  },

  // [first, first+step, …] up to and always including `last` (inclusive range).
  _strideIndices(first, last, step) {
    const out = [];
    for (let i = first; i < last; i += step) out.push(i);
    out.push(last);
    return out;
  },

  _concatIndices(...parts) {
    const n = parts.reduce((s, p) => s + p.length, 0);
    const out = new Int32Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  },

  // terrain.getColor(elevation, biome)'s red/green/blue, into out[0..2], without allocating
  // a p5.Color per cell: the same arithmetic as getColor + p5's lerpColor()/red() (the levels
  // ÷255 lerp, the ×255 round trip, the snap at t<0.01 / t>0.99), so the bytes stored from it
  // are identical; just ~10× faster for the skirt's thousands of cells.
  _groundColor(terrain, elevation, biome, out) {
    const colors = biome.colors;
    const range = biome.maxElevation - biome.minElevation;
    const position = (elevation - biome.minElevation) / range;
    const clampedPos = Math.max(0, Math.min(1, position));
    const colorIndex = clampedPos * (colors.length - 1);
    const lowerIndex = colorIndex | 0;
    const upperIndex = Math.min(lowerIndex + 1, colors.length - 1);
    const t = colorIndex - lowerIndex;
    if (t < 0.01 || t > 0.99) {
      const a = terrain._getCachedColor(colors[t < 0.01 ? lowerIndex : upperIndex])._array;
      out[0] = a[0] * 255; out[1] = a[1] * 255; out[2] = a[2] * 255;
      return out;
    }
    const lo = terrain._getCachedColor(colors[lowerIndex]).levels;
    const hi = terrain._getCachedColor(colors[upperIndex]).levels;
    const amt = Math.max(Math.min(t, 1), 0);
    for (let ch = 0; ch < 3; ch++) {
      const from = lo[ch] / 255, to = hi[ch] / 255;
      const l = (amt * (to - from) + from) * 255;
      out[ch] = Math.max(Math.min(l / 255, 1), 0) * 255;
    }
    return out;
  },

  // Average render-resolution vertex colours (cols × extRows × 3) down to the decimated
  // mesh: each kept vertex takes the tent-weighted average of the cells within `stride` of it.
  *_downsampleSteps(full, cols, extRows, colIdx, rowIdx, stride, out) {
    const mCols = colIdx.length, mRows = rowIdx.length;
    const R = stride - 1;
    for (let r = 0; r < mRows; r++) {
      const er = rowIdx[r];
      for (let c = 0; c < mCols; c++) {
        const ec = colIdx[c];
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (let dy = -R; dy <= R; dy++) {
          const yy = er + dy;
          if (yy < 0 || yy >= extRows) continue;
          const wy = stride - Math.abs(dy);
          for (let dx = -R; dx <= R; dx++) {
            const xx = ec + dx;
            if (xx < 0 || xx >= cols) continue;
            const w = wy * (stride - Math.abs(dx));
            const q = (yy * cols + xx) * 3;
            sr += full[q] * w; sg += full[q + 1] * w; sb += full[q + 2] * w; sw += w;
          }
        }
        const o = (r * mCols + c) * 4;
        out[o] = sr / sw + 0.5; out[o + 1] = sg / sw + 0.5; out[o + 2] = sb / sw + 0.5;
      }
      yield;
    }
  },

  // ---- draw (called each frame in GL mode, after GLBatch.begin() clears) --------
  // clip rect (logical px) matches the 2D game-area clip. When the resolution cap engages,
  // the mesh renders into a smaller offscreen buffer and blits up; else it draws direct.
  draw(game, clipX, clipY, clipW, clipH) {
    if (!this.available() || !this._buffers) return;
    const gl = GLBatch.gl;
    this._ensureProgram(gl);   // recompiles after a water-quality change (setQuality)
    // A style's per-frame work (its weather; its light bake, when the land or sun is new) runs
    // before anything below binds a target. A no-op in Classic.
    if (this._styled) GLStyle.frame(game);
    const ss = (typeof spriteSS === 'function') ? spriteSS() : 1;
    const cap = (typeof CONFIG !== 'undefined' && CONFIG.terrainMaxSS != null) ? CONFIG.terrainMaxSS : ss;
    const terrainSS = Math.min(ss, cap);
    const useFBO = !this._fboFailed && terrainSS < ss - 1e-3 && this._prepareFBO(gl, terrainSS);

    if (useFBO) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._fbo);
      gl.viewport(0, 0, this._fboW, this._fboH);
      this._renderMesh(gl, game, clipX, clipY, clipW, clipH, terrainSS, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, GLBatch.W, GLBatch.H);
      this._blit(gl, clipX, clipY, clipW, clipH, ss);
    } else {
      gl.viewport(0, 0, GLBatch.W, GLBatch.H);
      this._renderMesh(gl, game, clipX, clipY, clipW, clipH, ss, false);
    }

    // Restore the sprite batch's program so its quads draw next.
    if (GLBatch._prog) gl.useProgram(GLBatch._prog);
  },

  // Render sky + the lit height-field mesh into the current framebuffer. targetSS scales
  // only the scissor rect (the vertex projection is resolution-independent). isFBO clears
  // the whole target to sky first so the blit's linear edge samples sky.
  _renderMesh(gl, game, clipX, clipY, clipW, clipH, targetSS, isFBO) {
    const t = game.terrain, P = Projection;
    const ss = (typeof spriteSS === 'function') ? spriteSS() : 1;

    gl.useProgram(this._prog);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // Scissor to the game area, in the current target's pixels, GL origin bottom-left.
    const targetH = isFBO ? this._fboH : GLBatch.H;
    const bx = Math.max(0, Math.round(clipX * targetSS)), bw = Math.round(clipW * targetSS);
    const bh = Math.round(clipH * targetSS);
    const byTop = Math.round(clipY * targetSS);

    // Eased glacial severity + snow line: game.coldIndex jumps at year rollover, so ease the
    // rendered value toward it so the grade and snow line stay smooth.
    const coldT = (typeof game.coldIndex === 'number') ? game.coldIndex : 0;
    this._coldEased = (this._coldEased == null) ? coldT : this._coldEased + (coldT - this._coldEased) * 0.04;
    const _sm = game.seasonManager;
    const snowT = (_sm && _sm.getSnowLineElevation) ? _sm.getSnowLineElevation() : 1.0;
    this._snowEased = (this._snowEased == null) ? snowT : this._snowEased + (snowT - this._snowEased) * 0.06;
    // Modulate the glacial grade by winterness: full-strength in a glacial winter, gentle in
    // its summer, so the seasonal swing stays legible.
    const _winter = (_sm && _sm.getWinterness) ? _sm.getWinterness() : 0;
    const cold = this._coldEased * (0.32 + 0.68 * _winter);
    // Publish the graded cold to the sprite batch so plants/animals share the terrain's mood.
    if (typeof GLBatch !== 'undefined') GLBatch._cold = cold;

    // Sky fill: paint the game area with the haze colour first, so the gap above the far ridge
    // reads as sky. Cooled as the glacial deepens.
    const _hzB = (CONFIG.view3DHaze) || [206, 220, 230];
    const _hz = this._styled ? GLStyle.skyRGB(cold)
      : [_hzB[0] * (1 - 0.16 * cold), _hzB[1] * (1 - 0.06 * cold), Math.min(255, _hzB[2] * (1 + 0.05 * cold))];
    this._tss = targetSS;   // (a style's lines are measured in the target's pixels)
    gl.clearColor(_hz[0] / 255, _hz[1] / 255, _hz[2] / 255, 1);
    // Offscreen: clear the whole buffer to sky (so an upscaled edge samples sky), then scissor
    // the mesh. Direct: clear only the game area (scissored).
    if (isFBO) { gl.disable(gl.SCISSOR_TEST); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(bx, targetH - (byTop + bh), bw, bh);
    if (!isFBO) gl.clear(gl.COLOR_BUFFER_BIT);

    this._scene = { cold, hz: _hz };   // for the water-over-trees pass later this frame
    this._drawnFrame = frameCount;
    this._bindScene(gl, game, ss, cold, _hz);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._buffers.idx);
    this._drawVisible(gl, game, clipX, clipY, clipW, clipH);

    // Leave scissor off + mesh attribs disabled so the sprite batch draws clean.
    gl.disable(gl.SCISSOR_TEST);
    this._unbindScene(gl);
  },

  // The mesh program's uniforms for this frame, and its vertex attributes bound (the land's
  // buffers, the season's colours). Shared by the terrain draw and the water-over-trees pass.
  _bindScene(gl, game, ss, cold, _hz) {
    const t = game.terrain, P = Projection;
    const L = this._loc;
    gl.uniform1f(L.uAlpha, 1);
    gl.uniform1f(L.uWaterOnly, 0);
    gl.uniform1f(L.uK, P.K);
    gl.uniform1f(L.uLIFT, P.LIFT);
    gl.uniform1f(L.uBASE, P.BASE);
    gl.uniform1f(L.uScrollX, t.scrollX || 0);
    gl.uniform1f(L.uScrollY, t.scrollY || 0);
    gl.uniform1f(L.uViewX, CONFIG.viewX);
    gl.uniform1f(L.uViewY, CONFIG.viewY);
    gl.uniform1f(L.uViewZoom, CONFIG.viewZoom);
    gl.uniform1f(L.uSS, ss);
    gl.uniform1f(L.uW, GLBatch.W);
    gl.uniform1f(L.uH, GLBatch.H);
    gl.uniform1f(L.uWorldH, t._drawnWorldH || t.worldH || t.mapHeight || 1);
    gl.uniform1f(L.uSeasonBlend, game.seasonManager ? (game.seasonManager.transitionProgress || 0) : 0);
    // Sun from the upper-left on a grazing angle so slope faces separate into lit/shadow.
    gl.uniform3f(L.uSun, -0.48, -0.62, 0.54);
    gl.uniform1f(L.uAmbient, 0.52);
    const frost = (game.seasonManager && game.seasonManager.getWinterness) ? game.seasonManager.getWinterness() : 0;
    gl.uniform1f(L.uFrost, frost);
    gl.uniform3f(L.uFrostCol, 216 / 255, 232 / 255, 245 / 255);
    gl.uniform3f(L.uHazeCol, _hz[0] / 255, _hz[1] / 255, _hz[2] / 255);   // match the cooled sky fill
    gl.uniform1f(L.uHazeAmt, 0.55);
    // Water: scroll the ripples in real time; deep blue-green sea tint.
    gl.uniform1f(L.uTime, ((typeof millis === 'function') ? millis() : (Date.now())) * 0.001);
    gl.uniform3f(L.uWaterCol, 24 / 255, 64 / 255, 92 / 255);
    // Two-tone daylight; a warm sun key + a cool sky fill for the ambient.
    gl.uniform3f(L.uSunCol, 1.15, 1.06, 0.90);
    gl.uniform3f(L.uSkyCol, 0.74, 0.82, 0.98);
    // Glacial grade + creeping snow line (both eased above; snow line matches where the sim snows).
    gl.uniform1f(L.uCold, cold);
    gl.uniform3f(L.uColdTint, 0.82, 0.90, 1.08);
    gl.uniform1f(L.uSnowLine, this._snowEased);
    gl.uniform3f(L.uSnowCol, 0.93, 0.96, 1.0);
    // A style's own light, air and textures (and its say over some of the above).
    if (this._styled) GLStyle.bindTerrain(gl, L, game, this._tss || ss);

    const b = this._buffers;
    const bindAttr = (buf, loc, size, type = gl.FLOAT, stride = 0) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, type !== gl.FLOAT, stride, 0); };
    bindAttr(b.pos, this._aWorld, 4);
    bindAttr(b.nrm, this._aNormal, 3, gl.SHORT, 8);
    const morphing = this.morph < 1 && !!b.old;
    gl.uniform1f(L.uMorph, morphing ? this.morph : 1);
    if (morphing) {
      bindAttr(b.old, this._aOld, 3, gl.UNSIGNED_SHORT, 8);
      bindAttr(b.oldNrm, this._aOldN, 3, gl.SHORT, 8);
      bindAttr(b.oldCol, this._aOldCol, 3, gl.UNSIGNED_BYTE, 4);
    } else for (const a of [this._aOld, this._aOldN, this._aOldCol]) { gl.disableVertexAttribArray(a); gl.vertexAttrib3f(a, 0, 0, 0); }
    // Seasonal colour = bind the persistent per-season buffers for the current/next pair;
    // uSeasonBlend crossfades them. No per-season upload (see build()).
    const _sm2 = game.seasonManager;
    const curKey = _sm2 ? _sm2.currentKey : 'summer';
    const nextKey = _sm2 ? (_sm2.nextKey || curKey) : curKey;
    const ck = b.colByKey || {};
    bindAttr(ck[curKey] || ck.summer, this._aColCur, 3, gl.UNSIGNED_BYTE, 4);
    bindAttr(ck[nextKey] || ck[curKey] || ck.summer, this._aColNext, 3, gl.UNSIGNED_BYTE, 4);
  },

  _unbindScene(gl) {
    gl.disableVertexAttribArray(this._aWorld);
    gl.disableVertexAttribArray(this._aNormal);
    gl.disableVertexAttribArray(this._aColCur);
    gl.disableVertexAttribArray(this._aColNext);
    for (const a of [this._aOld, this._aOldN, this._aOldCol]) gl.disableVertexAttribArray(a);
  },

  // ---- water over the trees ------------------------------------------------------
  // A tarn's water drawn again, at waterOverTrees opacity, over the sprites in front of it (a
  // tree on the near shore stands up over the water in the 3D view), so the water still reads
  // through them. Just the tarn's own quads of the mesh (a small index buffer, rebuilt only
  // when the land or its tarns change), with the land fragments discarded and the canvas's
  // alpha left as it is: one small extra draw. Only on a frame the GL terrain drew.
  waterOverTrees: 0.5,
  _tarn: null,   // { key, buf, count }

  drawWaterOverlay(game) {
    if (!this.available() || !this._buffers || !this._prog || this._drawnFrame !== frameCount) return;
    const tb = this._tarnBuffer(game.terrain);
    if (!tb || !tb.count) return;
    const gl = GLBatch.gl, sc = this._scene;
    GLBatch._flush();                          // the sprites so far draw first
    if (GLBatch._olFlush) GLBatch._olFlush();
    const ss = (typeof spriteSS === 'function') ? spriteSS() : 1;
    const clip = game._worldClip();
    this._tss = ss;   // (straight onto the canvas, whatever the terrain's own buffer was)
    gl.useProgram(this._prog);
    gl.viewport(0, 0, GLBatch.W, GLBatch.H);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.max(0, Math.round(clip.x * ss)), GLBatch.H - Math.round((clip.y + clip.h) * ss),
               Math.round(clip.w * ss), Math.round(clip.h * ss));
    this._bindScene(gl, game, ss, sc.cold, sc.hz);
    gl.uniform1f(this._loc.uAlpha, this.waterOverTrees);
    gl.uniform1f(this._loc.uWaterOnly, 1);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tb.buf);
    gl.drawElements(gl.TRIANGLES, tb.count, this._mesh.idxType, 0);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.SCISSOR_TEST);
    this._unbindScene(gl);
    gl.useProgram(GLBatch._prog);
  },

  // The mesh quads over the land's tarns (terrain.features), as an index buffer. Rebuilt when
  // the mesh or the tarns change.
  _tarnBuffer(terrain) {
    const tarns = (terrain.features || []).filter(f => f.type === 'tarn');
    const M = this._mesh;
    if (!tarns.length || !M) return null;
    const key = this._dims.key + '|' + tarns.map(f => f.x.toFixed(1) + ',' + f.y.toFixed(1) + ',' + f.r).join(';');
    if (this._tarn && this._tarn.key === key) return this._tarn;
    const gl = GLBatch.gl, X = M.colX, Y = M.rowWorldY, mCols = X.length, mRows = Y.length;
    const list = [];
    for (const f of tarns) {
      const R = f.r + 2 * (M.colW || 2);   // a quad or two past the shore
      for (let r = 0; r < mRows - 1; r++) {
        if (Y[r + 1] < f.y - R || Y[r] > f.y + R) continue;
        for (let c = 0; c < mCols - 1; c++) {
          if (X[c + 1] < f.x - R || X[c] > f.x + R) continue;
          const cx = (X[c] + X[c + 1]) * 0.5 - f.x, cy = (Y[r] + Y[r + 1]) * 0.5 - f.y;
          if (cx * cx + cy * cy > R * R) continue;
          const a = r * mCols + c, b = a + 1, d = a + mCols, e = d + 1;
          list.push(a, d, b, b, d, e);
        }
      }
    }
    const idx = (M.idxType === gl.UNSIGNED_INT) ? new Uint32Array(list) : new Uint16Array(list);
    if (this._tarn && this._tarn.buf) gl.deleteBuffer(this._tarn.buf);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this._tarn = { key, buf, count: idx.length };
    return this._tarn;
  },

  // Draw only the mesh that can reach the frame: for each column block overlapping the view, the
  // run of its quad rows whose on-screen extent can meet the visible rect. A row's extent is
  // bounded by its world y (the vertex shader's projection) and the block's lowest and highest
  // elevation under the relief lift, so every culled triangle lies wholly off screen and the
  // image is unchanged. A little padding and a row/column of margin absorb float rounding.
  _drawVisible(gl, game, clipX, clipY, clipW, clipH) {
    const M = this._mesh, blocks = M.blocks, type = M.idxType, bytes = M.idxBytes;
    const extRows = M.extRows, qRows = extRows - 1;
    if (!this.cull) {
      for (const blk of blocks) gl.drawElements(gl.TRIANGLES, qRows * blk.perRow, type, blk.first * bytes);
      return;
    }
    // The visible rect in logical px: the scissor clip within the canvas, padded a little.
    const PAD = 2;
    const x0 = Math.max(0, clipX) - PAD, x1 = Math.min(CONFIG.canvasWidth, clipX + clipW) + PAD;
    const y0 = Math.max(0, clipY) - PAD, y1 = Math.min(CONFIG.canvasHeight, clipY + clipH) + PAD;
    if (x1 <= x0 || y1 <= y0) return;

    // Invert the vertex shader's view transform: screen x → world x (columns), screen y →
    // paint y (paintY = (worldY − scrollY)·K − elev·LIFT + BASE).
    const t = game.terrain, P = Projection;
    const zoom = CONFIG.viewZoom, K = P.K, LIFT = P.LIFT, BASE = P.BASE;
    const scrollX = t.scrollX || 0, scrollY = t.scrollY || 0;
    const wx0 = (x0 - CONFIG.viewX) / zoom + scrollX, wx1 = (x1 - CONFIG.viewX) / zoom + scrollX;
    const py0 = (y0 - CONFIG.viewY) / zoom, py1 = (y1 - CONFIG.viewY) / zoom;

    const qCols = M.cols - 1, colW = M.colW || (M.worldW / Math.max(1, qCols));
    const cMin = Math.max(0, Math.floor(wx0 / colW) - 1);
    const cMax = Math.min(qCols - 1, Math.ceil(wx1 / colW) + 1);
    if (cMax < cMin) return;

    const BLOCK = this.BLOCK_COLS, rowY = M.rowWorldY;
    const eMin = M.eMin, eMax = M.eMax;
    for (let bi = Math.floor(cMin / BLOCK), bEnd = Math.floor(cMax / BLOCK); bi <= bEnd; bi++) {
      const base = bi * extRows;
      let r0 = -1, r1 = -1;
      for (let er = 0; er < qRows; er++) {
        const hi = Math.max(eMax[base + er], eMax[base + er + 1]);
        const lo = Math.min(eMin[base + er], eMin[base + er + 1]);
        const top = (rowY[er] - scrollY) * K - hi * LIFT + BASE;          // highest it can reach
        const bottom = (rowY[er + 1] - scrollY) * K - lo * LIFT + BASE;   // lowest it can reach
        if (bottom >= py0 && top <= py1) { if (r0 < 0) r0 = er; r1 = er; }
      }
      if (r0 < 0) continue;
      r0 = Math.max(0, r0 - 1); r1 = Math.min(qRows - 1, r1 + 1);
      const blk = blocks[bi];
      gl.drawElements(gl.TRIANGLES, (r1 - r0 + 1) * blk.perRow, type, (blk.first + r0 * blk.perRow) * bytes);
    }
  },

  // ---- offscreen terrain buffer (resolution cap) -----------------------------
  // Ensure a colour-only framebuffer sized to the canvas × terrainSS exists. Returns false
  // (latching _fboFailed) on any GL failure so draw() falls back to a direct render.
  _prepareFBO(gl, terrainSS) {
    const w = Math.max(1, Math.round(CONFIG.canvasWidth * terrainSS));
    const h = Math.max(1, Math.round(CONFIG.canvasHeight * terrainSS));
    if (!this._blitProg && !this._buildBlitProgram(gl)) { this._fboFailed = true; return false; }
    if (this._fbo && this._fboW === w && this._fboH === h) return true;
    try {
      if (this._fboTex) gl.deleteTexture(this._fboTex);
      if (this._fbo) gl.deleteFramebuffer(this._fbo);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);   // soft upscale
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { gl.deleteTexture(tex); gl.deleteFramebuffer(fbo); this._fboFailed = true;
        console.warn('[glterrain] offscreen FBO incomplete; terrain cap disabled'); return false; }
      this._fbo = fbo; this._fboTex = tex; this._fboW = w; this._fboH = h;
      return true;
    } catch (e) {
      this._fboFailed = true;
      console.warn('[glterrain] FBO setup failed; terrain cap disabled:', e && e.message);
      return false;
    }
  },

  // Full-screen textured-quad program that copies the offscreen terrain onto the GL canvas.
  // UV is derived from clip position, so the only attribute is a 2D clip-space position.
  _buildBlitProgram(gl) {
    try {
      const vs = 'attribute vec2 aPos;varying vec2 vUV;' +
        'void main(){vUV=(aPos+1.0)*0.5;gl_Position=vec4(aPos,0.0,1.0);}';
      const fs = 'precision mediump float;varying vec2 vUV;uniform sampler2D uTex;' +
        'void main(){gl_FragColor=texture2D(uTex,vUV);}';
      const co = (ty, src) => { const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const p = gl.createProgram();
      gl.attachShader(p, co(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, co(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, 'aPos');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      this._blitProg = p; this._aBlitPos = 0;
      this._uBlitTex = gl.getUniformLocation(p, 'uTex');
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, 1,1, -1,-1, 1,1, -1,1]), gl.STATIC_DRAW);
      this._blitBuf = buf;
      return true;
    } catch (e) {
      console.warn('[glterrain] blit program build failed:', e && e.message);
      return false;
    }
  },

  // Copy the offscreen terrain onto the GL canvas, scissored to the game area (canvas px),
  // as an opaque blit (blend off); the offscreen game area is fully painted (sky + mesh).
  _blit(gl, clipX, clipY, clipW, clipH, ss) {
    gl.useProgram(this._blitProg);
    gl.enable(gl.SCISSOR_TEST);
    const bx = Math.max(0, Math.round(clipX * ss)), bw = Math.round(clipW * ss);
    const bh = Math.round(clipH * ss), byTop = Math.round(clipY * ss);
    gl.scissor(bx, GLBatch.H - (byTop + bh), bw, bh);
    gl.disable(gl.BLEND);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._blitBuf);
    gl.enableVertexAttribArray(this._aBlitPos);
    gl.vertexAttribPointer(this._aBlitPos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._fboTex);
    gl.uniform1i(this._uBlitTex, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(this._aBlitPos);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);   // sprite batch expects blend on
  }
};
