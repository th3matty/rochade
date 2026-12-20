// Checks chapter files before they are imported in the app: node scripts/check-chapter.ts content/*.json
import { readFileSync } from 'node:fs'
import { describeIssue, readChapterFile } from '../src/features/course/chapter-file.ts'

const paths = process.argv.slice(2)
if (paths.length === 0) {
  console.error('Usage: node scripts/check-chapter.ts <chapter file> [...]')
  process.exit(2)
}

let failed = false
for (const path of paths) {
  const result = readChapterFile(readFileSync(path, 'utf8'))
  if (!result.ok) {
    failed = true
    console.log(`${path}: ${result.problems.length} problem(s)`)
    for (const problem of result.problems) console.log(`  - ${describeIssue(problem)}`)
    continue
  }
  const { chapter, positions } = result.chapter
  const diagrams = positions.filter((position) => position.kind === 'lesson').length
  console.log(`${path}: chapter ${chapter.number} is fine, ${diagrams} diagram(s), ${positions.length - diagrams} exercise(s)`)
  for (const warning of result.warnings) console.log(`  ! ${describeIssue(warning)}`)
}
process.exit(failed ? 1 : 0)
