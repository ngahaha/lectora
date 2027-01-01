# Lectora Russian–English dictionary data

The lookup data in `dictionary-00.json` through `dictionary-15.json` is adapted from [OpenRussian.org](https://en.openrussian.org/dictionary-data), specifically the [public CSV backup](https://github.com/Badestrand/russian-dictionary/tree/50e210c4803237779cb562bc1abcea529066031c) at commit `50e210c4803237779cb562bc1abcea529066031c`.

Copyright and credit: OpenRussian contributors and upstream sources, including Wiktionary (word attributes and inflections), Dicipedia (translations), and Starling (inflections). See [OpenRussian's source list](https://en.openrussian.org/dictionary-data). No audio or example sentences are included.

The adapted dictionary data is available under [Creative Commons Attribution–ShareAlike 4.0 International](https://creativecommons.org/licenses/by-sa/4.0/); the license text is included in `DICTIONARY-LICENSE.txt`. The adaptation retains English translations and available grammatical word forms, normalizes stress and case for lookup, deduplicates entries, and adds a small number of grammatical form aliases that point to existing source definitions. It is split into 16 indexes for efficient browser loading. The backup is not the latest OpenRussian database; missing words and imperfect definitions are possible.

Reproduction: obtain the four source CSVs from the linked revision, then run `python build_dictionary.py /path/to/csv-folder`. This license applies to the adapted dictionary data, not to unrelated Lectora literary texts or user data.
