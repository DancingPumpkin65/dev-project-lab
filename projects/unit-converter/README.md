# Unit Converter

Use Node.js 24 or newer. No package install is required. Run from the repository root.

```sh
node projects/unit-converter/convert.mjs 2 km m
node projects/unit-converter/convert.mjs --list
node --test projects/unit-converter/convert.test.mjs
```

The example prints `2000`. Supported units are length (`m km cm mi ft`), mass (`kg g mg ug t lb oz`), and time (`s ms us ns min h d wk`). Days are fixed at 24 hours. Temperature supports `C`, `F`, and `K` and rejects values below absolute zero. Temperature differences use `delta_C`, `delta_F`, and `delta_K`. Differences may be negative and convert without shifting the zero point. Data sizes support `bit`, `B`, decimal `kB MB GB TB`, and binary `KiB MiB GiB TiB`. Unit symbols are case-sensitive. Invalid numbers, unsupported conversions and overflow report an error and exit with status 1.

Use `--batch FROM TO` with a JSON array on standard input to convert several numbers. For example, `echo '[1,2]' | node projects/unit-converter/convert.mjs --batch km m` prints `[1000,2000]`. Invalid entries report their one-based position and produce no output.

Append `--file=PATH` to either batch command to read the JSON from a named file. Append `--jsonl` to read and write one JSON record per nonblank line.

Use `--mixed` to convert a JSON array of `{ "value": 2, "from": "km", "to": "m" }` records from standard input. Each record sets its own units, and results appear in the same order.

Append `--places=N` to a conversion command for fixed decimal output with 0 to 15 decimal places. Batch output uses JSON strings to preserve trailing zeros. Values with magnitude at least `1e21` are outside fixed decimal output range.

Use `--significant=N` for 1 to 15 significant digits, with scientific notation when needed. Batch results are strings. Choose either `--significant` or `--places`.

Area supports `m2 cm2 km2 ft2 ha acre`. The acre uses 43,560 international square feet.

Conversion definitions follow [NIST SP 811, Appendix B](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors).

Volume supports `L mL uL cL cm3 in3 m3 ft3 gal_US gal_imp`. U.S. liquid and imperial gallons have separate symbols.

Speed supports `m/s km/h mph ft/s cm/s m/min ft/min kn`. A knot is one nautical mile per hour.

Pressure supports `Pa kPa MPa bar hPa mbar atm Torr psi`. Conversion uses the standard atmosphere and standard gravity definitions.

Energy supports `J kJ MJ GJ Wh kWh MWh cal kcal`. The calorie uses the thermochemical definition.

Power supports `W mW uW kW MW hp_electric hp_metric`. Electric and metric horsepower have distinct factors.

Plane angles support `rad deg turn grad arcmin arcsec mrad`. Negative values represent rotation in the opposite direction.

Frequency supports `uHz mHz Hz kHz MHz GHz THz rpm`. One revolution per minute represents one cycle per 60 seconds.

Use `--list-json` for a JSON object keyed by measurement family, with the accepted symbols in each family. It uses the same catalog as `--list`. Use `--list-family NAME` to print just the JSON array for one family.

Append `--details` to a single or batch conversion to emit JSON records with the original value, source unit, target unit, and result. Combine it with `--places=N` to get the result as a fixed-decimal string.

Data rates support `bit/s`, `kbit/s`, `Mbit/s`, `Gbit/s`, and the byte-size symbols with `/s` appended. For example, `80 Mbit/s` converts to `10 MB/s`.

Density supports `kg/m3`, `g/cm3`, `kg/L`, `g/L`, and `lb/ft3`.

Acceleration supports `m/s2`, `cm/s2`, `ft/s2`, and `g0` for standard gravity.

Force supports `N`, `kN`, `lbf`, and `kgf`.

Torque supports `N*m`, `kN*m`, `lbf*ft`, and `lbf*in`. Quote symbols containing `*` in shells that expand wildcards.

Running pace supports `s/km`, `min/km`, `s/mi`, and `min/mi`. Supply a positive value. Pace also converts to and from positive speed units. For example, `5 min/km` is `12 km/h`.

Fuel economy supports `km/L`, `mpg_US`, and `mpg_imp`. The gallon variants have different volumes. Convert between those units and consumption in `L/100km` or `L/km`. Supply a positive value.

Use `--compatible UNIT` to list valid target symbols as a JSON array, including reciprocal targets for pace and fuel economy. Use `--help` to see available commands.

Use `--factor FROM TO` to print the multiplier for two units in the same linear measurement family.

Use `--to-all VALUE UNIT` to convert to every compatible target in one JSON object keyed by unit symbol. Formatting options apply to each result.

Convert electrical current across SI scales using `A`, `mA`, `uA`, `kA`.

Convert electric potential across SI scales using `V`, `mV`, `uV`, `kV`.

Convert electrical resistance across SI scales using `ohm`, `kohm`, `Mohm`, `mohm`.

Convert charge and battery capacity units using `coulomb`, `Ah`, `mAh`, `uAh`.

Capacitance supports `farad`, `mF`, `uF`, `nF`, `pF`.

Inductance supports `H`, `mH`, `uH`, `nH`.

Conductance supports `S`, `mS`, `uS`, and `nS`.

Magnetic flux supports `Wb`, `mWb`, `uWb`, and `Mx`.

Magnetic flux density supports `T`, `mT`, `uT`, and `gauss`.

Volumetric flow supports `L/s`, `L/min`, `m3/h`, and `gal_US/min`.

Mass flow supports `kg/s`, `kg/h`, `g/s`, and `lb/h`.

Additional area symbols include `mm2`, `in2`, `yd2`, and `mi2`.

Additional length symbols include `mm`, `in`, `yd`, and `nmi`.

Inspired by [Qalculate!](https://github.com/Qalculate/libqalculate). The implementation and tests are original.
