const path = require("path");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const CopyWebpackPlugin = require("copy-webpack-plugin");
let BundleAnalyzerPlugin;
try { BundleAnalyzerPlugin = require('webpack-bundle-analyzer').BundleAnalyzerPlugin; } catch { /* optional */ }
const { execSync } = require('child_process');
const webpack = require('webpack');
let GIT_SHA = 'dev';
try { GIT_SHA = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* ignore */ }

module.exports = {
  mode: process.env.NODE_ENV === "production" ? "production" : "development",
  entry: {
    main: "./src/index.tsx",
    widget: "./src/embed.ts",
  },
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: ({ chunk }) => (chunk && chunk.name === 'widget' ? 'widget.js' : 'bundle.js'),
    clean: true,
  },
  module: {
    rules: [
      {
        test: /\.(ts|tsx)$/,
        exclude: /node_modules/,
        use: [
          {
            loader: "babel-loader",
            options: {
              presets: [
                "@babel/preset-env",
                "@babel/preset-react",
                "@babel/preset-typescript",
              ],
            },
          },
          {
            loader: "ts-loader",
          },
        ],
      },
      {
        test: /\.css$/,
        use: ["style-loader", "css-loader"],
      },
    ],
  },
  resolve: {
    extensions: [".tsx", ".ts", ".js"],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "public/index.html"),
      filename: "index.html",
    }),
  new webpack.DefinePlugin({ 'window.__BUILD_SHA__': JSON.stringify(GIT_SHA) }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: path.resolve(__dirname, "public"),
          to: path.resolve(__dirname, "dist"),
          filter: (p) => !p.endsWith("index.html"),
        },
        {
          from: path.resolve(__dirname, "public/index.html"),
          to: path.resolve(__dirname, "dist/404.html"),
        },
      ],
  }),
  ...(BundleAnalyzerPlugin && process.env.ANALYZE === '1' ? [new BundleAnalyzerPlugin({ analyzerMode: 'static', openAnalyzer: false })] : []),
  ],
  devServer: {
    static: {
      directory: path.join(__dirname, "public"),
    },
    port: 3000,
    host: "0.0.0.0",
    hot: true,
    allowedHosts: "all",
  },
};
