"""Check the QA catalogue conventions and regenerate its Markdown index."""
import argparse
from collections import Counter
from html import escape
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
QA = ROOT / 'docs/qa'
ID = r'QA-[A-Z]+-\d{3}'
STATUSES = ('automatizada', 'parcial', 'manual', 'pendiente', 'bloqueada')


def tests_in(path, source):
    """Recognize the test declarations used in this repository, not arbitrary source syntax."""
    if path.endswith('.rs'):
        return re.findall(
            r'#\[(?:tokio::)?test(?:\([^\]]*\))?\]\s*(?:#\[[^\]]+\]\s*)*(?:async\s+)?fn\s+(\w+)',
            source,
        )
    if path.endswith('.py'):
        return re.findall(r'(?m)^\s+def (test_\w+)\(', source)
    names = re.findall(r"(?m)^\s*test\('([^'\n]+)'", source)
    names += re.findall(r"(?m)^\s*name: '([^'\n]+)',\s*\n\s*(?:async fn|fn:)", source)
    for template in re.findall(r'(?m)^\s*name: `([^\n`]+)`,\s*\n\s*fn:', source):
        names.extend(template.replace('${engineName}', engine) for engine in ('chromium', 'webkit'))
    if 'test(`runner exit and JUnit: ${label}`' in source:
        labels = re.findall(r"(?m)^  \['([^']+)', '\[", source)
        names.extend(f'runner exit and JUnit: {label}' for label in labels)
    return names


def inventory():
    files = [
        *(ROOT / 'apps').glob('*/src-tauri/src/**/*.rs'),
        *(ROOT / 'crates').glob('*/src/**/*.rs'),
        *(ROOT / 'apps').glob('*/tests/*.mjs'),
        *(ROOT / 'apps/website/tests').glob('*.test.ts'),
        *(ROOT / 'tools/turso/test').glob('*.test.mjs'),
        *(ROOT / '.github/scripts').glob('test_*.py'),
        *(ROOT / 'apps/ensayo/tests').glob('test_*.py'),
    ]
    return {
        (relative, name)
        for file in files
        for relative in [file.relative_to(ROOT).as_posix()]
        for name in tests_in(relative, file.read_text(encoding='utf-8'))
    }


def matrix():
    implemented = inventory()
    seen = set()
    linked = set()
    scenarios = Counter()

    def register(id_, refs):
        if id_ in seen:
            raise ValueError(f'ID duplicado: {id_}')
        seen.add(id_)
        for ref in refs:
            parts = tuple(ref.split(' :: ', 1))
            if parts not in implemented:
                raise ValueError(f'{id_}: referencia inexistente: {ref}')
            linked.add(parts)

    rows = []
    for path in sorted((QA / 'features').glob('*.feature')):
        content = path.read_text(encoding='utf-8')
        if not content.startswith('# language: es\n'):
            raise ValueError(f'{path.name}: falta # language: es')
        headers = list(re.finditer(
            r'(?m)^  @(' + ID + r') @(P[0-2]) @(\w+) @(\w+)\n'
            r'  ((?:Escenario|Esquema del escenario)): (.+)$',
            content,
        ))
        if len(headers) != len(re.findall(r'(?m)^\s*(?:Escenario|Esquema del escenario):', content)):
            raise ValueError(f'{path.name}: falta ID, prioridad, nivel o estado')
        for index, match in enumerate(headers):
            id_, priority, level, status, keyword, title = match.groups()
            end = headers[index + 1].start() if index + 1 < len(headers) else len(content)
            block = content[match.end():end]
            refs = re.findall(r'(?m)^    # Prueba: (.+)$', block)
            environment = re.search(r'(?m)^    # Entorno: (.+)$', block)
            if (not environment or status not in STATUSES or
                    not all(re.search(rf'(?m)^    {step} ', block) for step in ('Dad[oa]s?', 'Cuando', 'Entonces'))):
                raise ValueError(f'{id_}: faltan pasos, estado o entorno')
            if keyword == 'Esquema del escenario' and '    Ejemplos:\n' not in block:
                raise ValueError(f'{id_}: faltan ejemplos')
            if status in ('automatizada', 'parcial', 'bloqueada') and not refs:
                raise ValueError(f'{id_}: falta la prueba implementada')
            register(id_, refs)
            scenarios[status] += 1
            cases = []
            for ref in refs:
                file, name = ref.split(' :: ', 1)
                cases.append(f'[`{name}`](../../{file})')
            rows.append(f'| {id_} | [{escape(title)}](features/{path.name}) | {priority} | '
                        f'{level.replace("_", " ")} | {"<br>".join(cases) or "—"} | {status} |')

    for match in re.finditer(r'(?m)^\| (QA-TEC-\d{3}) \| [^|]+ \| \`([^\`]+)\` \|',
                             (QA / 'TECHNICAL.md').read_text(encoding='utf-8')):
        register(match[1], [match[2]])
    if missing := implemented - linked:
        raise ValueError('Pruebas sin inventariar:\n' + '\n'.join(f'{p} :: {n}' for p, n in sorted(missing)))
    summary = ', '.join(f'{status}: {scenarios[status]}' for status in STATUSES)
    table = [
        '# Matriz de trazabilidad QA', '',
        'Generada desde [el catálogo Gherkin](features/) por el verificador de QA.',
        'Se cuenta una vez cada escenario esquemático, no cada fila de ejemplos.',
        'Las pruebas de soporte están en el [inventario técnico](TECHNICAL.md).', '',
        f'**Escenarios funcionales ({sum(scenarios.values())}):** {summary}.', '',
        '| ID | Escenario | Prioridad | Nivel | Prueba implementada | Cobertura |',
        '| --- | --- | --- | --- | --- | --- |',
        *rows, '',
    ]
    return '\n'.join(table), summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Actualizar TRACEABILITY.md')
    args = parser.parse_args()
    try:
        table, summary = matrix()
        destination = QA / 'TRACEABILITY.md'
        if args.write:
            destination.write_text(table, encoding='utf-8')
        elif not destination.exists() or destination.read_text(encoding='utf-8') != table:
            raise ValueError('TRACEABILITY.md desactualizada: ejecuta python .github/scripts/check_qa.py --write')
    except ValueError as error:
        parser.exit(1, f'{error}\n')
    print(summary)


if __name__ == '__main__':
    main()
