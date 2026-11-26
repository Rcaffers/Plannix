"""Fail-closed accounting for every formerly omitted P3 assertion."""
import hashlib
import json
from pathlib import Path


def verify_mapping(repo: Path):
    folder = repo / 'tests/timetable-p3-part3'
    inventory = json.loads((folder / 'retired-contract-inventory.json').read_text())
    mapping = json.loads((folder / 'restored-contract-map.json').read_text())
    expected = {(s['file'], row['line']): row['assertion']
                for s in inventory for row in s['rows']}
    assert len(expected) == 172, 'The reviewed inventory must contain 172 assertions'
    assert len(mapping['checks']) == 172, 'Every inventoried assertion needs one disposition'
    observed = set()
    targets = set()
    for check in mapping['checks']:
        case_id = (check['sourceFile'], check['sourceLine'])
        assert case_id in expected and case_id not in observed, 'Unknown/duplicate original assertion'
        observed.add(case_id)
        original = (repo / case_id[0]).read_text().splitlines()[case_id[1] - 1]
        assert original == expected[case_id], 'Original reviewed assertion changed'
        assert hashlib.sha256(original.encode()).hexdigest() == check['originalSha256']
        assert check['disposition'] in ('restored', 'replaced_obsolete_rule'), 'Unaccounted exclusion'
        if check['disposition'] == 'replaced_obsolete_rule':
            assert check.get('replacementAssertion') and check.get('adaptation'), 'Replacement needs exact test and rationale'
        target = (check['targetFile'], check['targetLine'])
        assert target not in targets, 'An assertion cannot stand in for multiple original checks'
        targets.add(target)
        restored = (repo / target[0]).read_text().splitlines()[target[1] - 1]
        assert restored.startswith('select extensions.'), 'Replacement must be an executable assertion'
        assert hashlib.sha256(restored.encode()).hexdigest() == check['restoredSha256']
    assert observed == set(expected), 'Missing original assertions'
    return {'inventoried': 172, 'restored': sum(c['disposition']=='restored' for c in mapping['checks']),
            'replacedObsoleteRule': sum(c['disposition']=='replaced_obsolete_rule' for c in mapping['checks']), 'excluded': 0,
            'mapping': 'tests/timetable-p3-part3/restored-contract-map.json',
            'targetSuites': sorted({c['targetFile'] for c in mapping['checks']})}
