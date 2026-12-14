//! 纯 Rust 离线指纹索引构建与 56.7 万分子实测基准工具
//! 用法：build_ecfp4_index <input.tsv (id\tsmiles)> <output.bin> [query_smiles]

use std::env;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::time::Instant;

use chem_core::{
    compute_morgan_ecfp4, parse_smiles, perceive_rings_and_aromaticity, FingerprintIndex,
    MolTopology,
};

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("用法: {} <input.tsv> <output.bin> [query_smiles]", args[0]);
        std::process::exit(1);
    }
    let in_path = &args[1];
    let out_path = &args[2];
    let query_smi = args
        .get(3)
        .map(|s| s.as_str())
        .unwrap_or("CC(=O)Oc1ccccc1C(=O)O");

    let file = File::open(in_path).expect("无法打开输入 TSV 文件");
    let reader = BufReader::new(file);

    let t0 = Instant::now();
    let mut index = FingerprintIndex::new();
    let mut total = 0usize;
    let mut ok = 0usize;

    for line in reader.lines().map_while(Result::ok) {
        let mut parts = line.splitn(2, '\t');
        let (Some(id), Some(smi)) = (parts.next(), parts.next()) else {
            continue;
        };
        if smi.is_empty() {
            continue;
        }
        total += 1;
        if let Ok(g) = parse_smiles(smi, id) {
            let topo = MolTopology::from_graph(&g);
            let rings = perceive_rings_and_aromaticity(&g, &topo);
            let fp = compute_morgan_ecfp4(&g, &topo, &rings);
            index.insert(id.to_string(), &fp);
            ok += 1;
        }
    }
    let dt_build = t0.elapsed().as_secs_f64();

    let t1 = Instant::now();
    let bin = index.to_binary();
    std::fs::write(out_path, &bin).expect("写入二进制索引失败");
    let dt_save = t1.elapsed().as_secs_f64();

    let t2 = Instant::now();
    let raw = std::fs::read(out_path).expect("回读二进制索引失败");
    let reloaded = FingerprintIndex::from_binary(&raw).expect("解析 CBFP 失败");
    let dt_load = t2.elapsed().as_secs_f64();

    let qg = parse_smiles(query_smi, "q").expect("解析查询 SMILES 失败");
    let qtopo = MolTopology::from_graph(&qg);
    let qrings = perceive_rings_and_aromaticity(&qg, &qtopo);
    let qfp = compute_morgan_ecfp4(&qg, &qtopo, &qrings);

    let t3 = Instant::now();
    let mut hits = Vec::new();
    for _ in 0..20 {
        hits = reloaded.search_top_k(&qfp, 0.5, 20);
    }
    let avg_ms = (t3.elapsed().as_secs_f64() * 1000.0) / 20.0;

    println!("=== 56.7 万级全量离线 ECFP4 索引构建与实测报告 ===");
    println!(
        "解析入库: {ok}/{total} ({:.2}%) | 构建耗时: {:.2}s ({:.0} mol/s)",
        ok as f64 * 100.0 / total.max(1) as f64,
        dt_build,
        total as f64 / dt_build
    );
    println!(
        "索引文件: {:.2} MB | 写入 {:.2}s | 冷加载 {:.2}s",
        bin.len() as f64 / (1024.0 * 1024.0),
        dt_save,
        dt_load
    );
    println!(
        "全库 Popcount 分桶相似度检索 (tau=0.5, Top-20): 平均 {:.2} ms/次 | 命中 {} 条 | Top-3: {:?}",
        avg_ms,
        hits.len(),
        &hits[..hits.len().min(3)]
    );
}
