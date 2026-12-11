# Hướng dẫn Markdown

Markdown là cách viết tài liệu bằng ký hiệu văn bản đơn giản. Mỗi ví dụ có phần nguồn và kết quả hiển thị.

## Tiêu đề

Nguồn: `# Tiêu đề`<br>
Kết quả:

# Tiêu đề

Dùng `#` đến `######` cho tiêu đề từ cấp 1 đến cấp 6.

## In đậm, in nghiêng và gạch ngang

Nguồn: `**đậm**`, `*nghiêng*`, `~~gạch ngang~~`<br>
Kết quả: **đậm**, *nghiêng*, ~~gạch ngang~~

## Danh sách

Danh sách thường, nguồn `- Táo` và `- Lê`:

- Táo
- Lê

Danh sách số, nguồn `1. Bước một` và `2. Bước hai`:

1. Bước một
2. Bước hai

Danh sách công việc, nguồn `- [x] Hoàn thành` và `- [ ] Tiếp theo`:

- [x] Hoàn thành
- [ ] Tiếp theo

## Liên kết

Nguồn: `[Trang chủ](https://example.com)`<br>
Kết quả: [Trang chủ](https://example.com)

## Hình ảnh

Nguồn: `![Mô tả ảnh](https://example.com/anh.png)`<br>
Kết quả:

![Mô tả ảnh](https://example.com/anh.png)

Thay địa chỉ ví dụ bằng URL ảnh hoặc đường dẫn ảnh tương đối với tài liệu.

## Mã nội dòng và khối mã

Nguồn: `` `console.log()` ``<br>
Kết quả: `console.log()`

Khối mã dùng ba dấu huyền. Nguồn:

````text
```js
console.log('Xin chào!');
```
````

Kết quả:

```js
console.log('Xin chào!');
```

## Trích dẫn

Nguồn: `> Một ý hay đáng ghi nhớ.`<br>
Kết quả:

> Một ý hay đáng ghi nhớ.

## Bảng

Nguồn:

```text
| Tên | Màu |
| --- | --- |
| Táo | Đỏ |
```

Kết quả:

| Tên | Màu |
| --- | --- |
| Táo | Đỏ |

## Đường kẻ ngang

Nguồn: `---` trên một dòng riêng.<br>
Kết quả:

---

## Công thức toán (KaTeX)

Nguồn: `$a^2 + b^2 = c^2$`<br>
Kết quả: $a^2 + b^2 = c^2$

Dùng `$$ ... $$` cho công thức trên một dòng riêng:

$$E = mc^2$$
