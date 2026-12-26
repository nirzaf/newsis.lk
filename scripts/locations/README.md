# Sri Lankan addresses

Run `python3 scripts/locations/build.py /path/to/SriLankaCitiesDatabase` at the repository root with the three JSON files from [SriLankaCitiesDatabase](https://github.com/yasithsfonseka/SriLankaCitiesDatabase). Review the generated changes in both build contexts together. The initial city file has Git blob ID `4fec547c34dfc016cc5c2a64405a83bd15d73cfe`.

The [postal snapshot](../../apps/storefront/src/lib/constants/lk-cities.md) retains checked districts, spelling aliases and leading zeros. Use the JSON source for province and district relationships and extra localities without a checked postal match. A blank postcode means the user must supply it where required. Never infer a district from postcode prefixes. No third-party lookup receives address data.

## Additional data licence

MIT License

Copyright (c) 2024 SKIDDOW

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
