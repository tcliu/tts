// Split a SQL script into statements on semicolons that are not inside a
// string literal, quoted identifier, dollar-quoted body, line comment, or
// block comment. The naive `sql.split(';')` breaks on semicolons inside
// comments, string literals, or `$$`-quoted function bodies, producing
// chunks starting with bare text that the server rejects with a syntax error.
export function splitSqlStatements(sql) {
  const statements = []
  let current = ''
  let inSingleQuote = false
  let inDoubleQuote = false
  let inLineComment = false
  let inBlockComment = false
  let dollarTag = null
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i]
    const next = sql[i + 1]
    if (dollarTag !== null) {
      if (char === '$' && sql.startsWith(dollarTag, i)) {
        current += dollarTag
        i += dollarTag.length - 1
        dollarTag = null
      } else {
        current += char
      }
    } else if (inLineComment) {
      current += char
      if (char === '\n') inLineComment = false
    } else if (inBlockComment) {
      current += char
      if (char === '*' && next === '/') {
        current += next
        i++
        inBlockComment = false
      }
    } else if (inSingleQuote) {
      current += char
      if (char === "'" && next === "'") {
        current += next
        i++
      } else if (char === "'") {
        inSingleQuote = false
      }
    } else if (inDoubleQuote) {
      current += char
      if (char === '"' && next === '"') {
        current += next
        i++
      } else if (char === '"') {
        inDoubleQuote = false
      }
    } else if (char === '$') {
      const match = /^\$[A-Za-z_0-9]*\$/.exec(sql.slice(i))
      if (match) {
        dollarTag = match[0]
        current += dollarTag
        i += dollarTag.length - 1
      } else {
        current += char
      }
    } else if (char === '-' && next === '-') {
      inLineComment = true
      current += char
    } else if (char === '/' && next === '*') {
      inBlockComment = true
      current += char
    } else if (char === "'") {
      inSingleQuote = true
      current += char
    } else if (char === '"') {
      inDoubleQuote = true
      current += char
    } else if (char === ';') {
      if (current.trim()) statements.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  if (current.trim()) statements.push(current.trim())
  return statements
}
