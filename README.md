# IRS ACA 1095-C AIR XML Preflight Linter

![IRS ACA 1095-C AIR XML Preflight Linter banner](media/banner.png)

**[Install from Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=flyinghippo.irs-aca-1095c-xml-linter)** · Quick Open: `ext install flyinghippo.irs-aca-1095c-xml-linter`

```bash
code --install-extension flyinghippo.irs-aca-1095c-xml-linter
```



Validate **IRS Form 1094-C / 1095-C AIR XML** (`Form1095CUpstreamDetail`) and CSV rosters locally inside VS Code before ACA filing. **Zero employee names or SSNs leave your machine**, and diagnostics/SARIF exports automatically mask SSNs to last-4 (`XXX-XX-1234`).

## Local Rules ($0, Zero Upload)
- `ACA_MANIFEST_TCC_INVALID` / `ACA_MANIFEST_EIN_INVALID` / `ACA_MANIFEST_TAXYR_INVALID` / `ACA_MANIFEST_COUNT_MISMATCH`: validates `ACATransmitterManifestReqDtl` and `Form1094CUpstreamDetail` headers (`TCC`, `EIN`, `TaxYr`/`PaymentYr`, and attached record count) when present.
- `ACA_SSN_INVALID`: checks exact 9-digit SSN format and blocks IRS AIR rejected area prefixes (`000`, `666`, `>=900`) and all-zero group/serial segments.
- `ACA_LINE14_INVALID` / `ACA_LINE16_INVALID`: validates IRS Line 14 (`1A`..`1U`) and Line 16 (`2A`..`2I`) codes.
- `ACA_LINE15_REQUIRED` / `ACA_LINE15_FORBIDDEN`: enforces Line 15 presence (`1B`-`1E`, `1J`-`1Q`, `1T`-`1U`) and rejects prohibited Line 15 amounts on `1A`, `1F`, `1G`, `1H`.
- `ACA_AFFORDABILITY_2026_FPL`: checks monthly employee contribution against the **2026 IRS 9.96% FPL safe harbor** (`$129.89/mo` on `$15,650` FPL).
- `ACA_4980H_NO_OFFER_RISK`: flags full-time `1H` rows missing a qualifying safe harbor code (`2A`-`2E`).
- Exports SSN-masked SARIF 2.1.0 locally for CI gates.

## Optional Companion Web Tool & Hosted MCP Passes
- **Web Validator (`2 free calls/day per IP`)**: [tryouraitools.com/tools/aca-1095c-xml-validator/](https://tryouraitools.com/tools/aca-1095c-xml-validator/?utm_source=github&utm_medium=readme&utm_campaign=irs_aca_1095c_2027)
- **30-Day Solo Pass (`$9` one-time, 1,000 checks, zero auto-renew)**: `https://www.creem.io/product/prod_34dKCEf27Tx4xWTisGufUx`
- **90-Day Team Pass (`$49` one-time, up to 5 devs, 15,000 shared checks, zero auto-renew)**: `https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce`
- **Key Claim & `mcp.json`**: `https://us-compliance-api.tryouraitools.com/claim`

> Technical XML/CSV preflight only; not tax, benefits, or legal advice.

## Feedback & Reviews

Found a real issue caught before CI/prod? Please [leave a quick review on VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=flyinghippo.irs-aca-1095c-xml-linter&ssr=false#review-details) (or open a GitHub issue) so we can prioritize new checks.
