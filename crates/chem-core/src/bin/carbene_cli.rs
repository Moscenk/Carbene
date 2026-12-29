//! Carbene chem-core 纯 Rust 原生可执行 CLI 工具
//!
//! 子命令：
//!   carbene-cli analyze "<SMILES>"          一键全维度分析（分子式/MW/TPSA/cLogP/CIP/官能团/NMR/IR）
//!   carbene-cli smiles "<SMILES>"           输出规范 SMILES、2D SVG 或 CDXML（可加 --svg / --cdxml / --3d）
//!   carbene-cli build-index <in.tsv> <out.bin>   构建紧凑 CBFP ECFP4 离线指纹索引
//!   carbene-cli search <index.bin> "<SMILES>" [min_tanimoto] [top_k]  毫秒级全库相似度检索

use std::env;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::time::Instant;

use chem_core::{
    analyze_molecule_workstation, compute_morgan_ecfp4, export_acs_svg, export_cdxml,
    generate_2d_coords, generate_3d_conformer, parse_smiles, perceive_rings_and_aromaticity,
    FingerprintIndex, MolTopology,
};

fn print_help() {
    eprintln!(
        "Carbene chem-core CLI (纯 Rust RDKit 级化学信息学内核)\n\n\
         用法:\n  \
           carbene-cli analyze \"<SMILES>\"                         全维度离线分析 (JSON)\n  \
           carbene-cli svg \"<SMILES>\"                             生成 2D ACS 出版级 SVG\n  \
           carbene-cli cdxml \"<SMILES>\"                           生成 ChemDraw CDXML\n  \
           carbene-cli 3d \"<SMILES>\"                              生成 3D UFF 最小化坐标 (XYZ)\n  \
           carbene-cli build-index <in.tsv> <out.bin>             构建 ECFP4 二进制索引\n  \
           carbene-cli search <index.bin> \"<SMILES>\" [tau] [k]    全库相似度 Top-K 检索"
    );
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        print_help();
        std::process::exit(1);
    }

    match args[1].as_str() {
        "analyze" => {
            let smi = args.get(2).unwrap_or_else(|| {
                print_help();
                std::process::exit(1);
            });
            let mut g = parse_smiles(smi, "cli").unwrap_or_else(|e| {
                eprintln!("SMILES 解析错误: {e}");
                std::process::exit(1);
            });
            generate_2d_coords(&mut g);
            let res = analyze_molecule_workstation(&mut g);
            match serde_json::to_string_pretty(&res) {
                Ok(json) => println!("{json}"),
                Err(e) => {
                    eprintln!("JSON 序列化失败: {e}");
                    std::process::exit(1);
                }
            }
        }
        "svg" => {
            let smi = args.get(2).unwrap_or_else(|| {
                print_help();
                std::process::exit(1);
            });
            let mut g = parse_smiles(smi, "cli").unwrap_or_else(|e| {
                eprintln!("SMILES 解析错误: {e}");
                std::process::exit(1);
            });
            generate_2d_coords(&mut g);
            println!("{}", export_acs_svg(&g));
        }
        "cdxml" => {
            let smi = args.get(2).unwrap_or_else(|| {
                print_help();
                std::process::exit(1);
            });
            let mut g = parse_smiles(smi, "cli").unwrap_or_else(|e| {
                eprintln!("SMILES 解析错误: {e}");
                std::process::exit(1);
            });
            generate_2d_coords(&mut g);
            println!("{}", export_cdxml(&g));
        }
        "3d" => {
            let smi = args.get(2).unwrap_or_else(|| {
                print_help();
                std::process::exit(1);
            });
            let mut g = parse_smiles(smi, "cli").unwrap_or_else(|e| {
                eprintln!("SMILES 解析错误: {e}");
                std::process::exit(1);
            });
            let rep = generate_3d_conformer(&mut g, 150);
            println!("{}", chem_core::export_xyz(&g, smi));
            eprintln!(
                "# UFF 能量: {:.2} -> {:.2} (迭代 {} 次, 收敛={})",
                rep.initial_energy, rep.final_energy, rep.iterations, rep.converged
            );
        }
        "build-index" => {
            if args.len() < 4 {
                print_help();
                std::process::exit(1);
            }
            let in_path = &args[2];
            let out_path = &args[3];
            let file = File::open(in_path).expect("无法打开输入 TSV");
            let reader = BufReader::new(file);
            let t0 = Instant::now();
            let mut index = FingerprintIndex::new();
            let mut ok = 0usize;
            for line in reader.lines().map_while(Result::ok) {
                let mut parts = line.splitn(2, '\t');
                if let (Some(id), Some(smi)) = (parts.next(), parts.next()) {
                    if let Ok(g) = parse_smiles(smi, id) {
                        let topo = MolTopology::from_graph(&g);
                        let rings = perceive_rings_and_aromaticity(&g, &topo);
                        let fp = compute_morgan_ecfp4(&g, &topo, &rings);
                        index.insert(id.to_string(), &fp);
                        ok += 1;
                    }
                }
            }
            let bin = index.to_binary();
            std::fs::write(out_path, &bin).expect("写入索引文件失败");
            println!(
                "已构建 {ok} 条分子索引 ({:.2} MB)，总耗时 {:.2}s",
                bin.len() as f64 / (1024.0 * 1024.0),
                t0.elapsed().as_secs_f64()
            );
        }
        "search" => {
            if args.len() < 4 {
                print_help();
                std::process::exit(1);
            }
            let idx_path = &args[2];
            let smi = &args[3];
            let tau: f64 = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(0.5);
            let top_k: usize = args.get(5).and_then(|s| s.parse().ok()).unwrap_or(20);

            let raw = std::fs::read(idx_path).expect("读取索引文件失败");
            let index = FingerprintIndex::from_binary(&raw).expect("解析 CBFP 索引失败");
            let g = parse_smiles(smi, "query").expect("解析查询 SMILES 失败");
            let topo = MolTopology::from_graph(&g);
            let rings = perceive_rings_and_aromaticity(&g, &topo);
            let fp = compute_morgan_ecfp4(&g, &topo, &rings);

            let t0 = Instant::now();
            let hits = index.search_top_k(&fp, tau, top_k);
            let ms = t0.elapsed().as_secs_f64() * 1000.0;
            println!("耗时 {ms:.2} ms，命中 {} 条:", hits.len());
            for (id, sim) in hits {
                println!("{id}\t{sim:.4}");
            }
        }
        _ => {
            print_help();
            std::process::exit(1);
        }
    }
}
