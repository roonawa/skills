QA の作業（テスト戦略、テスト設計、実行、回帰、認可、不具合の原因、修正の確認）は、ai-development-platform の aidev-qa-* の Skill に移りました。旧版の QA の Skill は、既存の案件の続きのために残しています。対応は ai-development-platform/docs/qa-migration-notes/README.md にあります。修正の確認の旧版（test-verify、uat-verify）は、一度も呼ばれていなかったため消しました。移行先は aidev-qa-fix-verify です。

・auto-inventory
メモリ（~/.claude/projects/<project>/memory/）の棚卸

・cause-repro
UAT不具合管理表のような自然言語で書かれた不具合の症状から実機での再現手順を明示する
（旧版。新しい案件では ai-development-platform の aidev-qa-cause-repro を使う）

・dev-test
ドキュメントがない根性案件で、ソースコードを基にテストケースを作らせる。自動化はやらない
（旧版。新しい案件では ai-development-platform の aidev-qa-test-design を使う）

・retro-html
どんなに洗練されたHTMLであろうと、問答無用にダサくしてしまう。おそろしい。

・skill-skill
skill.mdを生成するskill

・spec-basic
仕様書、要件定義書を基に基本設計書を作らせる

・spec-detail
仕様書、要件定義書、基本設計書を基に詳細設計書を作らせる

・spec-rec
要件定義の壁打ちを基に要件定義書を作らせる

・spec-test
詳細設計書を基にテスト仕様書を作らせる
（旧版。新しい案件では ai-development-platform の aidev-qa-test-design を使う）

・text-execute
不具合報告と修正内容の両方を基に、修正の是非を自動化テストで検証する。
（旧版。新しい案件では ai-development-platform の aidev-qa-test-run を使う）

・test-strategy
要件定義書、詳細設計書を基にテスト戦略を作成する
（旧版。新しい案件では ai-development-platform の aidev-qa-strategy を使う）

・wordpress-qa
Wordpress案件限定で、以下の流れを一気通貫に策定させる
品質リスク分析→QA観点整理→テスト戦略策定→自動化判断→CI生成方針策定→手動テスト→リリース判定基準

・xUnit
C#限定で、xUnit用の単体テストコードを生成させる。実装の再現ではなく仕様の検証に注力しているため、仕様変更に強い。