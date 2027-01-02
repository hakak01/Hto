# Credits

The CT scans are public, with patient names removed. They come from the NCI Imaging Data Commons (IDC) and were first published by The Cancer Imaging Archive (TCIA).

## Scan A: used in this project

- Patient AP-DCLM, collection VAREPOP-APOLLO. The right knee and right leg are in `data/`.
- Series: 1.3.6.1.4.1.14519.5.2.1.316561370253688566878926559732292622946
- DOI: https://doi.org/10.7937/ghkn-md15
- Licence: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
- Cite as: The Research for Precision Oncology Program and the Applied Proteogenomics Organizational Learning and Outcomes (APOLLO) Research Network (2024). VA Research Precision Oncology Program - APOLLO (VAREPOP-APOLLO). The Cancer Imaging Archive. https://doi.org/10.7937/ghkn-md15
- Changes made: the right knee was cut out of the scan (its CT values are not changed), the right leg was averaged down to 2 mm, and 3D surfaces, landmarks and pictures were made from the knee (`data/knee_surfaces.glb`, `data/popliteal_vein.glb`, `data/knee_page.json`, `data/surfaces.json`, `pictures/`). An X-ray view of the right leg was made from the scan (`data/leg_xray.jpg`). In the simulator page (`index.html`) and in pictures 7 to 9 and 11 to 15, varus was added in the upper tibia, and on the page and in pictures 11 and 13 to 15 the bone was cut and a wedge opened: these shapes are not the patient's own. For the C-arm page (`carm.html`, `data/carm_ct.bin.gz`) the knee was saved again with 256 grey steps, and the table, the other leg and the contrast in the arteries were taken out (the arteries now have the value of blood). The skin of the leg was made from the 2 mm leg (`data/leg_skin.glb`). The X-rays on that page and in pictures 18 to 31 are calculated from it, with varus and an open wedge added where the picture says so.

## Scan B: used only for comparison

- Patient TCGA-DD-A4NF, collection TCGA-LIHC. No data from this scan is stored here.
- Series: 1.3.6.1.4.1.14519.5.2.1.3344.4008.860298788877599621452193715340
- DOI: https://doi.org/10.7937/k9/tcia.2016.immqw8uq
- Licence: CC BY 3.0, https://creativecommons.org/licenses/by/3.0/
- Cite as: Erickson BJ, et al. (2016). Radiology Data from The Cancer Genome Atlas Liver Hepatocellular Carcinoma [TCGA-LIHC] collection. The Cancer Imaging Archive. https://doi.org/10.7937/k9/tcia.2016.immqw8uq

## Where the scans are kept

- Fedorov A, et al. National Cancer Institute Imaging Data Commons: Toward Transparency, Reproducibility, and Scalability in Imaging Artificial Intelligence. Radiographics 2023;43(12):e230180. https://doi.org/10.1148/rg.230180
- Clark K, et al. The Cancer Imaging Archive (TCIA): Maintaining and Operating a Public Information Repository. J Digit Imaging 2013;26:1045-1057. https://doi.org/10.1007/s10278-013-9622-7

The DOIs and licences were read from the IDC index (version 26). The wording of the two "Cite as" lines came from a web search, because the DOI website could not be opened. Check it on the DOI pages before a formal publication.

## Software used in the pages

`index.html`: three.js 0.147.0 (`app/three.min.js`, `app/OrbitControls.js`), MIT licence, see `app/three.LICENSE.txt`. Not changed.

`carm.html`: three.js r176 with its GLTFLoader and OrbitControls (`lib/three/`), MIT licence, see `lib/three/LICENSE`. Not changed. `js/drr.js` and `js/carm.js` come from the user's own project `hakak01/Distal-femur` and were changed. So do `js/xr.js`, `js/calib.js` and `js/panel.js` (headset).

Only for tests, not stored here: `iwer` 2.10.0, the Quest simulator of Meta, MIT licence, https://github.com/meta-quest/immersive-web-emulation-runtime
