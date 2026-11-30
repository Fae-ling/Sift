// Writes develop settings (Lightroom's crs: namespace) into XMP sidecars, for
// series colour matching. The RAW files are never touched. Every sidecar is
// backed up before it is changed, and a run can be undone as a whole.

import { promises as fs } from 'node:fs'
import { extname, join } from 'node:path'
import type { ExifTool } from 'exiftool-vendored'
import { RAW_EXTENSIONS, type DevelopInfo, type ExportResult, type MatchJob } from '@shared/types'

const isRaw = (path: string): boolean => RAW_EXTENSIONS.includes(extname(path).slice(1).toLowerCase())
export const sidecarOf = (path: string): string => path.slice(0, path.length - extname(path).length) + '.xmp'

const exists = (path: string): Promise<boolean> =>
  fs.access(path).then(
    () => true,
    () => false
  )

/**
 * Settings that belong to one photograph, not to the light or the look: crops,
 * geometry, and local corrections (masks, healing). They are never copied.
 * Names are exiftool's, which differ from the XMP names in places.
 */
export const PER_IMAGE = [
  'CropTop', 'CropLeft', 'CropBottom', 'CropRight', 'CropAngle', 'CropConstrainToWarp', 'CropConstrainToUnitSquare', 'HasCrop', 'CropWidth', 'CropHeight', 'CropUnit', 'CropUnits',
  'RetouchInfo', 'RetouchAreas', 'RedEyeInfo', 'LensBlur', 'RangeMask',
  'CircularGradientBasedCorrections', 'GradientBasedCorrections', 'PaintBasedCorrections', 'PaintBasedCorrectionMasks', 'MaskGroupBasedCorrections',
  'UprightVersion', 'UprightCenterMode', 'UprightCenterNormX', 'UprightCenterNormY', 'UprightFocalMode', 'UprightFocalLength35mm', 'UprightPreview', 'UprightTransformCount',
  'UprightTransform_0', 'UprightTransform_1', 'UprightTransform_2', 'UprightTransform_3', 'UprightTransform_4', 'UprightTransform_5',
  'UprightFourSegmentsCount', 'UprightFourSegments_0', 'UprightFourSegments_1', 'UprightFourSegments_2', 'UprightFourSegments_3', 'UprightDependentDigest', 'UprightGuidedDependentDigest',
  'PerspectiveUpright', 'PerspectiveVertical', 'PerspectiveHorizontal', 'PerspectiveRotate', 'PerspectiveAspect', 'PerspectiveScale', 'PerspectiveX', 'PerspectiveY',
  'RawFileName', 'AlreadyApplied'
]
/** White balance (exiftool's names): copied from a scene's own anchor, left as shot for a master look from other light. */
export const WHITE_BALANCE = ['WhiteBalance', 'ColorTemperature', 'Tint', 'IncrementalTemperature', 'IncrementalTint']

/** Keys exiftool reports that are not develop settings. */
const NOT_SETTINGS = new Set(['SourceFile', 'errors', 'warnings', 'ExifToolVersion'])

/** Reads what Lightroom saved into each RAW's sidecar, if anything. */
export async function readDevelop(et: ExifTool, paths: string[]): Promise<DevelopInfo[]> {
  const out: DevelopInfo[] = []
  for (const path of paths) {
    const none: DevelopInfo = { path, edited: false, exposure: null, whiteBalance: null, temperature: null, tint: null }
    const sidecar = sidecarOf(path)
    if (!isRaw(path) || !(await exists(sidecar))) {
      out.push(none)
      continue
    }
    try {
      const tags = (await et.readRaw(sidecar, { readArgs: ['-XMP-crs:all', '-j'] })) as Record<string, unknown>
      const keys = Object.keys(tags).filter((k) => !NOT_SETTINGS.has(k))
      const num = (k: string): number | null => (typeof tags[k] === 'number' ? (tags[k] as number) : typeof tags[k] === 'string' && Number.isFinite(parseFloat(tags[k] as string)) ? parseFloat(tags[k] as string) : null)
      out.push({
        path,
        edited: keys.length > 0,
        exposure: num('Exposure2012'),
        whiteBalance: typeof tags.WhiteBalance === 'string' ? tags.WhiteBalance : null,
        temperature: num('ColorTemperature'),
        tint: num('Tint')
      })
    } catch {
      out.push(none)
    }
  }
  return out
}

interface ManifestEntry {
  sidecar: string
  /** The copy taken before writing, or null when the sidecar did not exist. */
  backup: string | null
}
interface Manifest {
  runId: string
  at: number
  entries: ManifestEntry[]
}

const EMPTY_SIDECAR = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Sift">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""/>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
`

const signed = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(2)}`

/**
 * Carries out a run of sidecar writes. Each sidecar is copied into `backupDir`
 * first (or noted as new), and a manifest is kept there so `undoMatch` can put
 * everything back. Returns how many were written and which failed.
 */
export async function applyMatch(et: ExifTool, backupDir: string, runId: string, jobs: MatchJob[], now = Date.now()): Promise<ExportResult> {
  const result: ExportResult = { written: 0, failed: [] }
  const dir = join(backupDir, runId)
  await fs.mkdir(dir, { recursive: true })
  const manifest: Manifest = { runId, at: now, entries: [] }
  const save = (): Promise<void> => fs.writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1))
  for (const [i, job] of jobs.entries()) {
    try {
      if (!isRaw(job.path)) throw new Error('Only RAW files have sidecars; Sift never modifies originals.')
      if (job.from && !isRaw(job.from)) throw new Error('Settings can only be copied from a RAW file’s sidecar.')
      const sidecar = sidecarOf(job.path)
      const source = job.from ? sidecarOf(job.from) : null
      if (source && !(await exists(source))) throw new Error('The edited frame’s sidecar is gone; save its metadata to file in Lightroom again.')
      const had = await exists(sidecar)
      const backup = had ? join(dir, `${i}.xmp`) : null
      if (backup) await fs.copyFile(sidecar, backup)
      manifest.entries.push({ sidecar, backup })
      await save()
      if (!had) await fs.writeFile(sidecar, EMPTY_SIDECAR, { flag: 'wx' })
      if (source) {
        const skip = [...PER_IMAGE, ...(job.keepWhiteBalance ? WHITE_BALANCE : [])].map((t) => `--XMP-crs:${t}`)
        // Old settings go first, so nothing of a previous match lingers; ratings and labels stay.
        await et.write(sidecar, {}, { writeArgs: ['-overwrite_original', '-XMP-crs:all='] })
        await et.write(sidecar, {}, { writeArgs: ['-overwrite_original', '-tagsFromFile', source, '-XMP-crs:all', ...skip] })
        const extra: Record<string, string> = { 'XMP-crs:Exposure2012': signed(job.exposure) }
        if (job.keepWhiteBalance) extra['XMP-crs:WhiteBalance'] = 'As Shot'
        await et.write(sidecar, extra as never, { writeArgs: ['-overwrite_original'] })
      } else {
        const tags = (await et.readRaw(sidecar, { readArgs: ['-XMP-crs:ProcessVersion', '-j'] })) as Record<string, unknown>
        const write: Record<string, string> = { 'XMP-crs:Exposure2012': signed(job.exposure), 'XMP-crs:HasSettings': 'True' }
        if (tags.ProcessVersion == null) write['XMP-crs:ProcessVersion'] = '11.0'
        await et.write(sidecar, write as never, { writeArgs: ['-overwrite_original'] })
      }
      result.written++
    } catch (err) {
      result.failed.push({ path: job.path, error: (err as Error).message })
    }
  }
  return result
}

/**
 * Puts back every sidecar a run changed: the saved copy where there was one;
 * where the run created the sidecar, its develop settings are removed, and the
 * file too if nothing else (a rating, a label) has been written into it since.
 */
export async function undoMatch(et: ExifTool, backupDir: string, runId: string): Promise<ExportResult> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId)) throw new Error(`Invalid run: ${runId}`)
  const dir = join(backupDir, runId)
  const manifest = JSON.parse(await fs.readFile(join(dir, 'manifest.json'), 'utf8')) as Manifest
  const result: ExportResult = { written: 0, failed: [] }
  for (const e of manifest.entries) {
    try {
      if (e.backup) await fs.copyFile(e.backup, e.sidecar)
      else if (await exists(e.sidecar)) {
        await et.write(e.sidecar, {}, { writeArgs: ['-overwrite_original', '-XMP-crs:all='] })
        const left = (await et.readRaw(e.sidecar, { readArgs: ['-XMP:all', '-j'] })) as Record<string, unknown>
        const meaningful = Object.keys(left).filter((k) => !NOT_SETTINGS.has(k) && k !== 'XMPToolkit')
        if (!meaningful.length) await fs.rm(e.sidecar)
      }
      result.written++
    } catch (err) {
      result.failed.push({ path: e.sidecar, error: (err as Error).message })
    }
  }
  await fs.rm(dir, { recursive: true, force: true })
  return result
}
