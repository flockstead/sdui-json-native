import UIKit

/// 窓の中の読み上げの要素をたどる。入れ物そのもの（要素でないもの）は含めない。
///
/// 読み上げと同じたどり方にする：入れ物が子の要素（`accessibilityElements`・`accessibilityElementCount`）を持てばそれだけを、
/// 持たない View なら subviews をたどる。両方をたどると、同じ要素に 2 つの道で着いて 2 回数えてしまう（List の行）。
/// 同じ要素は 1 回だけ数える。
@MainActor
enum AccessibilityTree {
    /// [matches] が真を返す最初の要素。
    static func first(in root: NSObject, where matches: (NSObject) -> Bool) -> NSObject? {
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        // 木が循環していても止まるよう、一度見たものはたどらず、たどる数にも上限を置く。
        while let node = stack.popLast(), seen.count < 20_000 {
            guard seen.insert(ObjectIdentifier(node)).inserted else { continue }
            if node.isAccessibilityElement, matches(node) { return node }
            if let children = node.accessibilityElements as? [NSObject], !children.isEmpty {
                stack.append(contentsOf: children)
                continue
            }
            let count = node.accessibilityElementCount()
            if count != NSNotFound, count > 0 {
                stack.append(contentsOf: (0 ..< count).compactMap { node.accessibilityElement(at: $0) as? NSObject })
            } else if let view = node as? UIView {
                stack.append(contentsOf: view.subviews)
            }
        }
        return nil
    }

    /// 全部の要素。
    static func elements(in root: NSObject) -> [NSObject] {
        var found: [NSObject] = []
        _ = first(in: root) { element in
            found.append(element)
            return false
        }
        return found
    }

    /// 読み上げのラベルが [label] の要素。
    static func element(labeled label: String, in root: NSObject) -> NSObject? {
        first(in: root) { $0.accessibilityLabel == label }
    }
}
