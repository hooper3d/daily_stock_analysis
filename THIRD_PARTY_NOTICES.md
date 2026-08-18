# Third-Party Notices

This repository includes software derived from third-party projects. The
following notice applies to the files identified below.

## AlphaSift

- Project: AlphaSift
- Source: https://github.com/ZhuLinsen/alphasift
- Referenced revision: `9f522747caafd3c0b1ddb7e14d5cf44c8580b6cf`
- License: Apache License 2.0
- Included and modified files: `src/services/screening/**/*.py` and
  `src/services/screening/strategies/*.yaml`
- License copy: `src/services/screening/LICENSE`

The included code has been modified and integrated into
`daily_stock_analysis`. Per-file headers identify the source revision and
modification status.

## a-stock-data

- Project: a-stock-data
- Source: https://github.com/simonlin1212/a-stock-data
- Referenced revision: `4e06e5be7a76039ba2c7e723d48ae47e0646077c`
- Copyright: 2026 Simon Lin
- License: Apache License 2.0
- Included and modified file: `data_provider/cninfo_fetcher.py`
- License copy: `src/services/screening/LICENSE` (Apache License 2.0 text)

The referenced CNInfo implementation has been modified to use DSA's data
contracts, exact-symbol filtering, caching, diagnostics, and fail-open
behavior.
