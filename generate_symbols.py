import urllib.request
import json

# We'll just generate a dummy list of top US and BIST symbols, but real ones to avoid API failures
us_symbols = ["AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "NVDA", "BRK.B", "UNH", "JNJ", "JPM", "V", "PG", "MA", "HD", "CVX", "ABBV", "LLY", "MRK", "PEP", "KO", "PFE", "BAC", "TMO", "COST", "AVGO", "CSCO", "MCD", "ABT", "DHR", "ACN", "WFC", "DIS", "LIN", "TXN", "NEE", "VZ", "AMD", "PM", "CRM", "NKE", "RTX", "HON", "BMY", "QCOM", "UNP", "INTC", "LOW", "COP", "SPGI", "IBM", "CAT", "BA", "GS", "INTU", "AMGN", "ELV", "PLD", "GE", "MDT", "SBUX", "DE", "LMT", "ISRG", "BLK", "SYK", "GILD", "T", "MDLZ", "C", "NOW", "TJX", "CB", "MMC", "ADI", "BKNG", "AMAT", "ZTS", "MO", "PGR", "CI", "BDX", "SO", "DUK", "REGN", "BSX", "VRTX", "EOG", "SLB", "CME", "EQIX", "ITW", "AON", "NOC", "CSX", "KLAC", "ATVI", "WM", "SHW", "MU", "TGT", "ICE", "CL", "FISV", "Hum", "FCX", "GD", "PNC", "HCA", "SNPS", "EMR", "F", "MCK", "NXPI", "MCO", "ORLY", "OXY", "ETN", "CDNS", "KMB", "GPN", "PH", "APH", "VLO", "MPC", "MAR", "CTAS", "AEP", "SRE", "TRV", "ADSK", "MSI", "PSX", "TEL", "AIG", "LRCX", "JCI", "TT", "CMG", "MS", "AFL", "IQV", "AZO", "TDG", "EXC", "PAYX", "HLT", "ROP", "D", "BIIB", "CHTR", "PCAR", "WMB", "ROST", "KMI", "WBA", "CTSH", "MNST", "ALGN", "PRU", "XEL", "IDXX", "YUM", "CNC", "WELL", "ED", "PEG", "MTD", "ILMN", "STZ", "A", "EA", "MTB", "FAST", "CPRT", "KDP", "WST", "DHI", "APTV", "VRSK", "SPG", "OTIS", "KR", "AWK", "DD", "BKR", "CTVA", "ALL", "CEG", "ODFL", "DLTR", "CSGP", "ROK", "WEC", "PPG", "GWW", "HPQ", "VICI", "ON", "EXR", "DFS", "EFX", "CDW", "TROW", "FANG", "AMP", "VRSN", "EBAY", "FTNT", "KEYS", "CBRE", "ZBH", "GPC", "DTE", "EIX", "WTW", "HES", "FITB", "ANET", "CAH", "GLW", "O", "DOV", "URI", "KHC", "MCHP", "AWK", "FMC", "TSCO", "PXD", "IT", "HSY", "XYL", "CHD", "NUE", "WBD", "FE", "ALB", "CPB", "LYB", "STE", "VMC", "MLM", "VTR", "FAS", "CZR", "MGM"]

bist_symbols = ["THYAO", "ASELS", "EREGL", "GARAN", "BIMAS", "AKBNK", "KCHOL", "TUPRS", "SISE", "SAHOL", "YKBNK", "FROTO", "TCELL", "PGSUS", "ISCTR", "ENKAI", "SASA", "HEKTS", "TOASO", "PETKM", "KOZAL", "TAVHL", "ARCLK", "EKGYO", "KRDMD", "ODAS", "VAKBN", "HALKB", "TTKOM", "ALARK", "OYAKC", "SOKM", "GUBRF", "KOZAA", "ASTOR", "ENJSA", "CCOLA", "MGROS", "DOAS", "ALBRK", "TSKB", "ZOREN", "ISGYO", "BERA", "TKFEN", "AYDEM", "GWIND", "GESAN", "SMRTG", "ALFAS", "EUREN", "AHGAZ", "CWENE", "CANTE", "QUAGR", "BRSAN", "MIATK", "KCAER", "CIMSA", "AKSA", "VESBE", "DOHOL", "SKBNK", "TRGYO", "ZRGYO", "KORDS", "MAVI", "TUKAS", "AKSEN", "ISMEN", "SELEC", "LOGO", "OTKAR", "AYGAZ", "TMSN", "ULKER", "AEFES", "AGHOL", "ECILC", "BRISA", "DEVA", "YATAS", "KARYE", "NTHOL", "TRILC", "GESAN", "SMRTG", "ALFAS", "EUREN", "AHGAZ", "CWENE", "CANTE", "QUAGR", "BRSAN", "MIATK", "KCAER", "CIMSA", "AKSA", "VESBE", "DOHOL", "SKBNK", "TRGYO", "ZRGYO", "KORDS", "MAVI", "TUKAS", "AKSEN", "ISMEN", "SELEC", "LOGO", "OTKAR", "AYGAZ", "TMSN", "ULKER", "AEFES", "AGHOL", "ECILC", "BRISA", "DEVA", "YATAS", "KARYE", "NTHOL", "TRILC"]

import os
with open("server/expand-universe.ts", "a") as f:
    f.write("\nconst US_SYMBOLS = " + json.dumps(list(set(us_symbols))) + ";\n")
    f.write("const BIST_SYMBOLS = " + json.dumps(list(set(bist_symbols))) + ";\n")
    f.write("""
  let usCount = 0;
  for (const sym of US_SYMBOLS) {
    if (!ASSET_UNIVERSE.find(a => a.symbol === sym)) {
      ASSET_UNIVERSE.push({ symbol: sym, name: sym, assetType: 'us_stock', basePrice: 100, dailyVolumeMillions: 500, sectorOrCategory: 'S&P 500' });
      usCount++;
    }
  }
  console.log(`[Universe] Added ${usCount} new US stocks.`);

  let bistCount = 0;
  for (const sym of BIST_SYMBOLS) {
    if (!ASSET_UNIVERSE.find(a => a.symbol === sym)) {
      ASSET_UNIVERSE.push({ symbol: sym, name: sym, assetType: 'bist', basePrice: 100, dailyVolumeMillions: 50, sectorOrCategory: 'BIST 100' });
      bistCount++;
    }
  }
  console.log(`[Universe] Added ${bistCount} new BIST stocks.`);
  console.log(`[Universe] Total Universe Size: ${ASSET_UNIVERSE.length}`);
}
""")
