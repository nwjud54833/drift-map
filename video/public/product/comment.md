<!-- driftmap-contract-review -->
## DriftMap contract review

**FAIL** · fail on `breaking` · response contract

Baseline: `order.v1.json` (1 sample)  
Candidate: `order.v2.json` (1 sample)

**3 breaking** · 1 warning · 0 safe · 0 info

| Severity | Path | Change | Baseline | Candidate | Explanation |
| --- | --- | --- | --- | --- | --- |
| BREAKING | `/currency` | Required field removed | string | missing | The field existed in the baseline contract but is absent from all candidate samples. For response compatibility this is classified as breaking. |
| BREAKING | `/customer_id` | Required field removed | number | missing | The field existed in the baseline contract but is absent from all candidate samples. For response compatibility this is classified as breaking. |
| BREAKING | `/total` | Type changed | number | string | The inferred JSON kind changed from number to string. Any kind-set difference is conservatively classified as breaking. |
| WARNING | `/customerId` | Optional field added | absent | number | The field appears in candidate samples (1/1). Sample inference considers it required. For response compatibility this is classified as warning. |

[Inspect full diff in DriftMap Workbench](https://driftmap.in/workbench?review=z.H4sIAAAAAAACCqWOsWoDMRBEf-WYWgno0vjUJo3BnUlt1qstRHTaYyXbGHP_Hs5cbFynncfMmxvOYjVpQfAOF7WfOhELwg0pIoBzejM5J7nAodAoCPjcbTvW0oy4dQ8Ykwm3-xJM6qSlCmaHI1XJqbxOPkL359_RUTICfFdpnPJCovJplNKWploUO9z7avHwsfFw4JOZFL4i4Hv_BYemjTKC74dhobXpuLZ8P88OTCWmSO31zDP915tVDt-_DwOe_u2qn38BFMy1nWwBAAA)

> Sample inference is evidence, not proof of the producer's formal schema.
