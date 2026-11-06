# Data attribution

Grand Comics Database (GCD), https://www.comics.org/ — bibliographic records, indexed stories, character identities/appearances and creator credits, from the GCD bulk data distribution. GCD-derived data is used under **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**: https://creativecommons.org/licenses/by-sa/4.0/.

Credit the Grand Comics Database and link back to https://www.comics.org/ wherever its data is displayed. Preserve the licence and attribution when sharing this derived database. Transformations include filtering US comic issues through 1963, field normalization, deriving candidate first appearances, and retaining source-record provenance; they do not constitute GCD's endorsement or a rights clearance. Snapshot retrieval time and upstream identifiers are recorded per field in `provenance` and per snapshot in the ignored cache manifest.

GCD source code was consulted only to document the dump format and the normal download form. The importer does not copy the source code or include the bulk dump in this repository. Raw dumps remain outside Git. See `pipeline/sources/gcd/README.md` for scope and the current live-access limitation.
