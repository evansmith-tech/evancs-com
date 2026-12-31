---
layout: default
title: Reading List
---


### Heads Up

I only put stuff here if I've read it - so it might be a little sparse (2026).

### Books & Core Foundational Texts

<!-- * [Designing Data-Intensive Applications]()
    - Essential for understanding the trade-offs between B-Trees and LSM-Trees, which dictates how hardware I/O patterns (random vs. sequential) affect application performance. -->
<!-- * [Database Internals]()
    - Provides a low-level blueprint for storage engines, specifically how to structure on-disk binary formats and page layouts for efficient retrieval. -->
<!-- * [Transaction Processing: Concepts and Techniques]()
    - The "bible" for learning how to ensure data integrity (ACID) during hardware or power failures, which is the primary responsibility of a storage layer. -->
<!-- * [Readings in Database Systems (The "Red Book")]()
    - A historical perspective on why certain storage architectures won over others, offering insight into the long term evolution of data persistence. -->

* [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/)
    - Specifically the persistence and virtualization section, it demystifies how the OS interacts with storage controllers/drivers/etc, and how virtualized devices work. 

<!-- * [The Design and Implementation of the FreeBSD Operating System]()
    - A masterclass in Unix File System (UFS) architecture that teaches the complexities of metadata management and inode allocation. -->
<!-- * [The Art of Computer Systems Performance Analysis]()
    - Equips you with the statistical rigor needed to distinguish between a genuine storage bottleneck and transient system noise during benchmarking. -->

---

### Papers & Digital Resources

* [Paper of the Week Club](/paper-of-the-week-club/)
    - A weekly log of papers and chapters I've read, dropping every Saturday.
* [CMU Database Group Youtube](https://www.youtube.com/@CMUDatabaseGroup/videos)
    - High-quality lectures on modern storage trends like NVMe-optimization and persistent memory integration.
* [FIO Output Explained](https://tobert.github.io/post/2014-04-17-fio-output-explained.html)
    - A practical guide to interpreting the industry-standard tool for storage benchmarking, ensuring you understand latency percentiles over simple averages.
* [I/O Plumbing Tests with FIO](https://blog.purestorage.com/purely-technical/io-plumbing-tests-with-fio/)
    - Focuses on the "plumbing" of the Linux I/O stack, helping engineers identify whether performance issues reside in the application, the kernel, or the hardware.
* [Storage Performance Basics for Deep Learning](https://developer.nvidia.com/blog/storage-performance-basics-for-deep-learning/)
    - Explores the modern shift toward high-throughput, low-latency storage requirements driven by GPU-heavy workloads and massive datasets.

---
