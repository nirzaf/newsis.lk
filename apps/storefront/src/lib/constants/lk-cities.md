# Sri Lankan checkout locations

Snapshot checked on 26 December 2026. Each row stores the display name, a five-digit postcode string and optional search aliases. The checkout loads the directory locally with its address step. No address queries are sent to a lookup service.

- [Sri Lanka Post](https://slpost.gov.lk/postcode_new/) supplies the 2,111 post office entries. Use the office district tags, since postcode prefixes can cross district boundaries. Check ambiguous names against the [postcode directory](https://slpost.gov.lk/wp-content/uploads/2022/11/POST-CODE-BOOK-.pdf).
- [Maduka Jayalath's reference](https://github.com/madurapa/sri-lanka-provinces-districts-cities) supplies the district names, additional spellings and Colombo zones. Ten of the fifteen numbered zones supplement the postal list. Keep the neighbourhood as a search alias, including Borella for Colombo 8.
- For updates, compare the public post office selector by postcode with cities.sql and districts.sql as data. Check differing district names before accepting additions. Retain common names like Negombo, Malabe and Mount Lavinia and verify spelling variants. Udahorombuwa (60043) is in Rideegama, Kurunegala. Run the checkout location tests after updating the snapshot. The postal list is not a census of every settlement.

## Reference data licence

The MIT License (MIT)

Copyright (c) 2016 Maduka Jayalath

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
